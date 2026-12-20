import { createHash, createHmac, randomBytes } from "node:crypto";

const OPERATOR_ROLES = new Set(["admin", "field_officer"]);
const TOPICS = new Set(["wildlife_sighting", "crop_or_livestock_damage", "safety_guidance", "other"]);
const CALLER_STATUSES = new Set(["waiting_staff", "connected"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeCallTopic(value) {
  const topic = String(value || "").trim();
  return TOPICS.has(topic) ? topic : "other";
}

export function isTerminalCallStatus(status) {
  return ["ended", "missed", "failed", "expired"].includes(String(status));
}

function tokenHash(token) {
  return createHash("sha256").update(String(token || "")).digest("hex");
}

function publicCall(row) {
  return {
    id: String(row.id),
    status: row.status,
    topic: row.topic,
    language: row.language,
    created_at: row.created_at,
    expires_at: row.expires_at,
    operator_user_id: row.operator_user_id ? String(row.operator_user_id) : null,
  };
}

function sendSocket(socket, value) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(value));
}

function parseIceUrls(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => /^(stun|stuns|turn|turns):[^\s,]+$/i.test(item))
    .slice(0, 8);
}

export function buildCallIceConfiguration({ callId, stunUrls = "", turnUrls = "", turnSecret = "", nowSeconds = Math.floor(Date.now() / 1000) }) {
  const iceServers = [];
  const stun = parseIceUrls(stunUrls).filter((url) => /^(stun|stuns):/i.test(url));
  const turns = parseIceUrls(turnUrls).filter((url) => /^(turn|turns):/i.test(url));
  if (stun.length) iceServers.push({ urls: stun });

  // Coturn REST credentials are short-lived and derived on the server. The shared
  // secret is never returned to a browser; clients receive only a one-hour credential.
  if (turns.length && String(turnSecret).length >= 32 && UUID_RE.test(String(callId || ""))) {
    const username = `${Math.floor(nowSeconds) + 3600}:${callId}`;
    const credential = createHmac("sha1", String(turnSecret)).update(username).digest("base64");
    iceServers.push({ urls: turns, username, credential });
  }

  return {
    ice_servers: iceServers,
    relay_configured: turns.length > 0 && String(turnSecret).length >= 32,
  };
}

export function parseCallSignal(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw ?? "");
  if (text.length > 18000) return null;
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    return null;
  }
  if (!message || typeof message !== "object" || Array.isArray(message)) return null;

  if (message.type === "join") {
    const callerToken = String(message.caller_token || "");
    if (callerToken.length < 32 || callerToken.length > 128) return null;
    return { type: "join", caller_token: callerToken };
  }

  if (message.type === "hangup") return { type: "hangup", payload: {} };
  if ((message.type === "offer" || message.type === "answer")
    && message.payload && typeof message.payload === "object"
    && !Array.isArray(message.payload)
    && ["offer", "answer"].includes(message.payload.type)
    && typeof message.payload.sdp === "string"
    && message.payload.sdp.length <= 16000) {
    return { type: message.type, payload: { type: message.payload.type, sdp: message.payload.sdp } };
  }
  if (message.type === "ice" && message.payload && typeof message.payload === "object" && !Array.isArray(message.payload)) {
    const candidate = message.payload.candidate;
    if (candidate === null) return { type: "ice", payload: { candidate: null } };
    if (!candidate || typeof candidate !== "string" || candidate.length > 2048) return null;
    const sdpMid = message.payload.sdpMid;
    const sdpMLineIndex = message.payload.sdpMLineIndex;
    const usernameFragment = message.payload.usernameFragment;
    if (sdpMid !== null && sdpMid !== undefined && (typeof sdpMid !== "string" || sdpMid.length > 256)) return null;
    if (sdpMLineIndex !== null && sdpMLineIndex !== undefined
      && (!Number.isInteger(sdpMLineIndex) || sdpMLineIndex < 0 || sdpMLineIndex > 255)) return null;
    if (usernameFragment !== null && usernameFragment !== undefined
      && (typeof usernameFragment !== "string" || usernameFragment.length > 256)) return null;
    return {
      type: "ice",
      payload: {
        candidate,
        sdpMid: sdpMid ?? null,
        sdpMLineIndex: sdpMLineIndex ?? null,
        ...(usernameFragment ? { usernameFragment } : {}),
      },
    };
  }
  return null;
}

function validCallId(request, reply) {
  if (!UUID_RE.test(String(request.params?.id || ""))) {
    reply.code(404).send({ error: "This WLMS call is not available." });
    return false;
  }
  return true;
}

export function registerCallRoutes(app, pool, requireAuth, checkOrigin) {
  const livePeers = new Map();

  async function loadCall(callId) {
    const result = await pool.query(
      `SELECT id, caller_token_hash, status, topic, language, operator_user_id, created_at, expires_at
       FROM app_call_sessions WHERE id = $1 AND expires_at > now()`,
      [callId]
    );
    return result.rows[0] || null;
  }

  function peerMap(callId) {
    const key = String(callId);
    let peers = livePeers.get(key);
    if (!peers) {
      peers = { caller: null, operator: null };
      livePeers.set(key, peers);
    }
    return peers;
  }

  async function endCall(callId, reason, actorId = null) {
    const safeReason = String(reason || "ended").slice(0, 40);
    const result = await pool.query(
      `UPDATE app_call_sessions
       SET status = 'ended', ended_at = now(), updated_at = now(), end_reason = $2
       WHERE id = $1 AND status IN ('assistant', 'waiting_staff', 'connected')
       RETURNING id`,
      [callId, safeReason]
    );
    if (result.rowCount) {
      const peers = livePeers.get(String(callId));
      for (const socket of [peers?.caller, peers?.operator]) {
        sendSocket(socket, { type: "hangup", payload: { reason: safeReason } });
      }
      await pool.query(
        "INSERT INTO audit_events (actor_id, action, entity, record_id, metadata) VALUES ($1, 'call.ended', 'AppCall', $2, $3::jsonb)",
        [actorId, String(callId), JSON.stringify({ reason: safeReason })]
      );
    }
    return result.rowCount > 0;
  }

  async function attachSignalSocket(socket, request, role, callId, operatorId = null) {
    let joined = false;
    let finished = false;
    const peers = peerMap(callId);
    const joinTimer = setTimeout(() => socket.close(1008, "Call authorization timed out"), 8000);
    const cleanup = async () => {
      if (finished) return;
      finished = true;
      clearTimeout(joinTimer);
      const current = livePeers.get(String(callId));
      const isCurrentSocket = current?.[role] === socket;
      if (isCurrentSocket) current[role] = null;
      if (current && !current.caller && !current.operator) livePeers.delete(String(callId));
      if (!joined || !isCurrentSocket) return;
      try {
        if (role === "caller") {
          await pool.query(
            `UPDATE app_call_sessions SET status = 'ended', ended_at = now(), updated_at = now(), end_reason = 'caller_disconnected'
             WHERE id = $1 AND status IN ('waiting_staff', 'connected')`,
            [callId]
          );
          sendSocket(current?.operator, { type: "hangup", payload: { reason: "caller_disconnected" } });
        } else {
          await pool.query(
            `UPDATE app_call_sessions
             SET status = 'waiting_staff', operator_user_id = NULL, accepted_at = NULL, updated_at = now()
             WHERE id = $1 AND status = 'connected' AND operator_user_id = $2`,
            [callId, operatorId]
          );
          sendSocket(current?.caller, { type: "operator_disconnected", payload: {} });
        }
      } catch (error) {
        request.log.warn({ err: error, callId, role }, "Could not update disconnected WLMS call");
      }
    };

    socket.on("message", (raw) => {
      void (async () => {
        const message = parseCallSignal(raw);
        if (!message) {
          socket.close(1008, "Invalid call signaling message");
          return;
        }
        if (!joined) {
          if (message.type !== "join") {
            socket.close(1008, "Join authorization is required");
            return;
          }
          const row = await loadCall(callId);
          if (!row) {
            socket.close(1008, "Call has expired");
            return;
          }
          if (role === "caller") {
            if (!CALLER_STATUSES.has(row.status) || tokenHash(message.caller_token) !== row.caller_token_hash) {
              socket.close(1008, "Caller authorization failed");
              return;
            }
          } else if (row.status !== "connected" || String(row.operator_user_id) !== String(operatorId)) {
            socket.close(1008, "Operator is not assigned to this call");
            return;
          }
          if (peers[role] && peers[role] !== socket) peers[role].close(1000, "Call reconnected elsewhere");
          peers[role] = socket;
          joined = true;
          clearTimeout(joinTimer);
          sendSocket(socket, { type: "joined", payload: { role } });
          const other = role === "caller" ? peers.operator : peers.caller;
          sendSocket(other, { type: "peer_joined", payload: { role } });
          return;
        }

        if (message.type === "join") {
          socket.close(1008, "This socket is already joined");
          return;
        }
        if (message.type === "hangup") {
          await endCall(callId, role === "caller" ? "caller_hangup" : "operator_hangup", operatorId);
          socket.close(1000, "Call ended");
          return;
        }
        const other = role === "caller" ? peers.operator : peers.caller;
        if (other?.readyState === 1) sendSocket(other, { type: message.type, payload: message.payload });
      })().catch((error) => {
        request.log.warn({ err: error, callId, role }, "WLMS call signaling failed");
        socket.close(1011, "Call signaling failed");
      });
    });
    socket.on("close", () => { void cleanup(); });
    socket.on("error", () => { void cleanup(); });
  }

  app.get("/api/public/calls/:id/config", {
    config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!validCallId(request, reply)) return;
    const call = await loadCall(request.params.id);
    if (!call) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    return buildCallIceConfiguration({
      callId: String(call.id),
      stunUrls: process.env.WLMS_CALL_STUN_URLS,
      turnUrls: process.env.WLMS_CALL_TURN_URLS,
      turnSecret: process.env.WLMS_CALL_TURN_SECRET,
    });
  });

  app.post("/api/public/calls", {
    config: { rateLimit: { max: 3, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const callerToken = randomBytes(32).toString("base64url");
    const language = ["ne", "en"].includes(String(request.body?.language || "ne")) ? String(request.body?.language || "ne") : "ne";
    const result = await pool.query(
      `INSERT INTO app_call_sessions (caller_token_hash, status, topic, language, expires_at)
       VALUES ($1, 'assistant', 'other', $2, now() + interval '45 minutes')
       RETURNING id, status, topic, language, created_at, expires_at`,
      [tokenHash(callerToken), language]
    );
    await pool.query(
      "INSERT INTO audit_events (action, entity, record_id, metadata) VALUES ('call.created', 'AppCall', $1, $2::jsonb)",
      [String(result.rows[0].id), JSON.stringify({ language })]
    );
    return reply.code(201).send({ call: publicCall(result.rows[0]), caller_token: callerToken });
  });

  app.post("/api/public/calls/:id/request-staff", {
    config: { rateLimit: { max: 3, timeWindow: "15 minutes" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    const token = String(request.body?.caller_token || "");
    const topic = normalizeCallTopic(request.body?.topic);
    const result = await pool.query(
      `UPDATE app_call_sessions
       SET status = 'waiting_staff', topic = $3, updated_at = now()
       WHERE id = $1 AND caller_token_hash = $2 AND status = 'assistant' AND expires_at > now()
       RETURNING id, status, topic, language, created_at, expires_at`,
      [request.params.id, tokenHash(token), topic]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    await pool.query(
      "INSERT INTO audit_events (action, entity, record_id, metadata) VALUES ('call.staff_requested', 'AppCall', $1, $2::jsonb)",
      [String(result.rows[0].id), JSON.stringify({ topic })]
    );
    return { call: publicCall(result.rows[0]) };
  });

  app.post("/api/public/calls/:id/status", {
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    if (!validCallId(request, reply)) return;
    const token = String(request.body?.caller_token || "");
    const result = await pool.query(
      `SELECT id, status, topic, language, created_at, expires_at, operator_user_id
       FROM app_call_sessions WHERE id = $1 AND caller_token_hash = $2`,
      [request.params.id, tokenHash(token)]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    return { call: publicCall(result.rows[0]) };
  });

  app.post("/api/public/calls/:id/end", async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    const token = String(request.body?.caller_token || "");
    const row = await pool.query(
      "SELECT id FROM app_call_sessions WHERE id = $1 AND caller_token_hash = $2",
      [request.params.id, tokenHash(token)]
    );
    if (!row.rowCount) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    await endCall(request.params.id, "caller_hangup");
    return { ended: true };
  });

  app.get("/api/admin/calls", { preHandler: requireAuth }, async (request, reply) => {
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      `SELECT id, status, topic, language, created_at, expires_at
       FROM app_call_sessions
       WHERE status IN ('waiting_staff', 'connected') AND expires_at > now()
       ORDER BY created_at ASC LIMIT 30`
    );
    return { calls: result.rows.map(publicCall) };
  });

  app.post("/api/admin/calls/:id/accept", { preHandler: requireAuth }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      `UPDATE app_call_sessions
       SET status = 'connected', operator_user_id = $2, accepted_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'waiting_staff' AND expires_at > now()
       RETURNING id, status, topic, language, created_at, expires_at, operator_user_id`,
      [request.params.id, request.user.id]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "This call was answered by another operator or has expired." });
    await pool.query(
      "INSERT INTO audit_events (actor_id, action, entity, record_id, metadata) VALUES ($1, 'call.accepted', 'AppCall', $2, '{}'::jsonb)",
      [request.user.id, String(result.rows[0].id)]
    );
    return { call: publicCall(result.rows[0]) };
  });

  app.post("/api/admin/calls/:id/end", { preHandler: requireAuth }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      "SELECT id FROM app_call_sessions WHERE id = $1 AND operator_user_id = $2 AND status = 'connected'",
      [request.params.id, request.user.id]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This call is not assigned to your account." });
    await endCall(request.params.id, "operator_hangup", request.user.id);
    return { ended: true };
  });

  const expiryTimer = setInterval(() => {
    void pool.query("UPDATE app_call_sessions SET status = $expired$, ended_at = COALESCE(ended_at, now()), updated_at = now(), end_reason = $ttl_expired$ WHERE status IN ($assistant$, $waiting_staff$, $connected$) AND expires_at <= now()")
      .catch((error) => app.log.warn({ err: error }, "Could not expire old WLMS call sessions"));
  }, 60 * 1000);
  expiryTimer.unref?.();
  app.addHook("onClose", async () => clearInterval(expiryTimer));
  app.get("/api/public/calls/:id/signal", {
    websocket: true,
    config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    preHandler: async (request, reply) => {
      if (!validCallId(request, reply)) return;
      if (!request.headers.origin || !checkOrigin(request, reply)) {
        if (!reply.sent) reply.code(403).send({ error: "WLMS calls require an approved app origin." });
      }
    },
  }, (socket, request) => attachSignalSocket(socket, request, "caller", request.params.id));

  app.get("/api/admin/calls/:id/signal", {
    websocket: true,
    config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    preHandler: [requireAuth, async (request, reply) => {
      if (!validCallId(request, reply)) return;
      if (!request.headers.origin || !checkOrigin(request, reply)) {
        if (!reply.sent) reply.code(403).send({ error: "WLMS calls require an approved app origin." });
        return;
      }
      if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    }],
  }, (socket, request) => attachSignalSocket(socket, request, "operator", request.params.id, request.user.id));
}
