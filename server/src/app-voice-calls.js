import { createHmac } from "node:crypto";

const onlineUsers = new Map();
const onlineUserProfiles = new Map();
const ringingTimers = new Map();
const RING_TIMEOUT_MS = 40_000;
const MAX_SIGNAL_BYTES = 48 * 1024;

function sendSocket(socket, payload) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(payload));
}
function sendUser(userId, payload) {
  const sockets = onlineUsers.get(String(userId));
  if (!sockets?.size) return false;
  for (const socket of sockets) sendSocket(socket, payload);
  return true;
}
export function canShareCallPresence(viewer, subject) {
  if (!viewer || !subject) return false;
  if (viewer.role === "admin" || subject.role === "admin") return true;
  const viewerSites = Array.isArray(viewer.site_ids) ? viewer.site_ids : [];
  const subjectSites = Array.isArray(subject.site_ids) ? subject.site_ids : [];
  return viewerSites.some((siteId) => subjectSites.includes(siteId));
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function validateCallSignal(value, type) {
  if (!isObject(value)) throw Object.assign(new Error("Invalid call signal."), { statusCode: 400 });
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded, "utf8") > MAX_SIGNAL_BYTES) throw Object.assign(new Error("Call signal is too large."), { statusCode: 413 });
  if (type === "ice" && typeof value.candidate !== "string") throw Object.assign(new Error("Invalid ICE candidate."), { statusCode: 400 });
  if ((type === "offer" || type === "answer") && (value.type !== type || typeof value.sdp !== "string" || value.sdp.length > MAX_SIGNAL_BYTES)) {
    throw Object.assign(new Error("Invalid session description."), { statusCode: 400 });
  }
  return value;
}

export function registerAppVoiceCallRoutes(app, pool) {
  app.get("/api/calls/ice-config", { preHandler: async (request, reply) => {
    const token = request.cookies?.nws_session;
    if (!token) return reply.code(401).send({ error: "Authentication required." });
    try {
      const claims = request.server.jwt.verify(token);
      const result = await pool.query("SELECT id,status,session_version FROM app_users WHERE id=$1", [claims.sub]);
      const row = result.rows[0];
      if (!row || row.status !== "active" || Number(claims.sv || 0) !== Number(row.session_version || 0)) return reply.code(401).send({ error: "Session expired." });
      request.user = row;
    } catch { return reply.code(401).send({ error: "Session expired." }); }
  } }, async (request) => {
    const stun = String(process.env.WLMS_STUN_URL || "stun:stun.l.google.com:19302").trim();
    const turnUrls = String(process.env.WLMS_TURN_URL || "").split(",").map((url) => url.trim()).filter(Boolean);
    const sharedSecret = String(process.env.WLMS_TURN_SHARED_SECRET || "").trim();
    const iceServers = [{ urls: stun }];
    if (turnUrls.length && sharedSecret.length >= 32) {
      const expiry = Math.floor(Date.now() / 1000) + 3600;
      const username = `${expiry}:${request.user.id}`;
      const credential = createHmac("sha1", sharedSecret).update(username).digest("base64");
      iceServers.push({ urls: turnUrls, username, credential });
    }
    return { iceServers, relayAvailable: iceServers.length > 1, relayRequiredForReliableMobileCalling: true };
  });

  app.get("/api/calls/contacts", { preHandler: async (request, reply) => {
    const token = request.cookies?.nws_session;
    if (!token) return reply.code(401).send({ error: "Authentication required." });
    try {
      const claims = request.server.jwt.verify(token);
      const result = await pool.query("SELECT id,email,full_name,role,status,site_ids,session_version FROM app_users WHERE id=$1", [claims.sub]);
      const user = result.rows[0];
      if (!user || user.status !== "active" || Number(claims.sv || 0) !== Number(user.session_version || 0)) return reply.code(401).send({ error: "Session expired." });
      request.user = user;
    } catch {
      return reply.code(401).send({ error: "Session expired." });
    }
  } }, async (request) => {
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.role
       FROM app_users u
       JOIN emergency_communication_profiles p ON p.user_id=u.id
       JOIN emergency_communication_consents c ON c.user_id=u.id AND c.channel='app_call' AND c.consented=true
       WHERE u.status='active' AND u.id<>$1
         AND ($2='admin' OR u.role='admin' OR u.site_ids && $3::text[])
       ORDER BY lower(u.full_name), lower(u.email)
       LIMIT 200`,
      [request.user.id, request.user.role, request.user.site_ids || []]
    );
    return { contacts: result.rows.map((row) => ({ ...row, online: Boolean(onlineUsers.get(String(row.id))?.size) })) };
  });

  app.get("/api/calls/history", { preHandler: async (request, reply) => {
    const token = request.cookies?.nws_session;
    if (!token) return reply.code(401).send({ error: "Authentication required." });
    try {
      const claims = request.server.jwt.verify(token);
      const result = await pool.query("SELECT id,email,full_name,role,status,site_ids,session_version FROM app_users WHERE id=$1", [claims.sub]);
      const user = result.rows[0];
      if (!user || user.status !== "active" || Number(claims.sv || 0) !== Number(user.session_version || 0)) return reply.code(401).send({ error: "Session expired." });
      request.user = user;
    } catch {
      return reply.code(401).send({ error: "Session expired." });
    }
  } }, async (request) => {
    const result = await pool.query(
      `SELECT c.id,c.status,c.created_at,c.answered_at,c.ended_at,c.end_reason,
              c.caller_id,c.callee_id,
              caller.full_name AS caller_name, callee.full_name AS callee_name
       FROM app_voice_calls c
       JOIN app_users caller ON caller.id=c.caller_id
       JOIN app_users callee ON callee.id=c.callee_id
       WHERE c.caller_id=$1 OR c.callee_id=$1
       ORDER BY c.created_at DESC LIMIT 50`,
      [request.user.id]
    );
    return { calls: result.rows };
  });

  app.get("/api/calls/ws", { websocket: true }, (socket, request) => {
    const origin = request.headers.origin;
    if (origin && !app.allowedOrigins.has(origin)) {
      socket.close(1008, "Origin not allowed");
      return;
    }
    const token = request.cookies?.nws_session;
    let user;
    try {
      const claims = app.jwt.verify(token || "");
      // Resolve current account and session version before accepting signalling.
      pool.query("SELECT id,email,full_name,role,status,site_ids,session_version FROM app_users WHERE id=$1", [claims.sub])
        .then(async (result) => {
          const row = result.rows[0];
          if (!row || row.status !== "active" || Number(claims.sv || 0) !== Number(row.session_version || 0)) {
            socket.close(1008, "Authentication required");
            return;
          }
          const consent = await pool.query("SELECT consented FROM emergency_communication_consents WHERE user_id=$1 AND channel='app_call'", [row.id]);
          user = { ...row, callEnabled: Boolean(consent.rowCount && consent.rows[0].consented) };
          const key = String(user.id);
          if (user.callEnabled) {
            if (!onlineUsers.has(key)) onlineUsers.set(key, new Set());
            onlineUsers.get(key).add(socket);
            // Keep only the fields needed for team-scoped presence authorization.
            onlineUserProfiles.set(key, { id: key, role: user.role, site_ids: Array.isArray(user.site_ids) ? user.site_ids : [] });
            for (const [otherId, sockets] of onlineUsers) {
              if (otherId === key) continue;
              const otherProfile = onlineUserProfiles.get(otherId);
              if (canShareCallPresence(user, otherProfile)) {
                for (const peer of sockets) sendSocket(peer, { type: "presence", userId: key, online: true });
                sendSocket(socket, { type: "presence", userId: otherId, online: true });
              }
            }
          }
          sendSocket(socket, { type: "ready", userId: key, callEnabled: user.callEnabled });
        })
        .catch(() => socket.close(1011, "Authentication unavailable"));
    } catch {
      socket.close(1008, "Authentication required");
      return;
    }

    let messageCount = 0;
    let windowStarted = Date.now();
    let messageQueue = Promise.resolve();
    let socketAlive = true;
    socket.on("pong", () => { socketAlive = true; });
    const heartbeat = setInterval(() => {
      if (!socketAlive) { socket.terminate(); return; }
      socketAlive = false;
      try { socket.ping(); } catch { socket.terminate(); }
    }, 30_000);
    heartbeat.unref?.();
    socket.on("message", (raw) => {
      messageQueue = messageQueue.then(async () => {
      if (!user) return;
      try {
        if (Date.now() - windowStarted > 10_000) { messageCount = 0; windowStarted = Date.now(); }
        messageCount += 1;
        if (messageCount > 60) throw Object.assign(new Error("Call signalling rate limit exceeded."), { statusCode: 429 });
        const message = JSON.parse(raw.toString());
        if (!isObject(message) || typeof message.type !== "string") throw new Error("Invalid call message.");

        if (message.type === "invite") {
          const calleeId = String(message.calleeId || "");
          if (!calleeId || calleeId === String(user.id)) throw new Error("Choose another WLMS user to call.");
          const eligibility = await pool.query(
            `SELECT u.id,u.full_name,u.status
             FROM app_users u
             JOIN emergency_communication_profiles p ON p.user_id=u.id
             JOIN emergency_communication_consents c ON c.user_id=u.id AND c.channel='app_call' AND c.consented=true
             WHERE u.id=$1 AND u.status='active' AND ($2='admin' OR u.role='admin' OR u.site_ids && $3::text[])`,
            [calleeId, user.role, user.site_ids || []]
          );
          const callerConsent = await pool.query(
            "SELECT consented FROM emergency_communication_consents WHERE user_id=$1 AND channel='app_call'",
            [user.id]
          );
          if (!callerConsent.rowCount || !callerConsent.rows[0].consented) throw new Error("Enable WLMS internet-call consent before placing a call.");
          if (!eligibility.rowCount) throw new Error("This user has not enabled WLMS internet calls.");
          if (!onlineUsers.get(calleeId)?.size) {
            sendSocket(socket, { type: "unavailable", calleeId, reason: "offline" });
            return;
          }
          const insert = await pool.query(
            "INSERT INTO app_voice_calls (caller_id,callee_id,status) VALUES ($1,$2,'ringing') RETURNING id,created_at",
            [user.id, calleeId]
          );
          const call = insert.rows[0];
          await pool.query("INSERT INTO app_voice_call_events (call_id,actor_id,event_type) VALUES ($1,$2,'invited')", [call.id,user.id]);
          sendSocket(socket, { type: "call:created", callId: call.id, peer: { id: calleeId, name: eligibility.rows[0].full_name } });
          sendUser(calleeId, { type: "call:incoming", callId: call.id, caller: { id: String(user.id), name: user.full_name || "WLMS user" } });
          const timer = setTimeout(async () => {
            try {
              const updated = await pool.query("UPDATE app_voice_calls SET status='missed',ended_at=now(),end_reason='no_answer' WHERE id=$1 AND status='ringing' RETURNING id", [call.id]);
              if (updated.rowCount) {
                await pool.query("INSERT INTO app_voice_call_events (call_id,actor_id,event_type) VALUES ($1,$2,'missed')", [call.id,user.id]);
                sendUser(user.id, { type: "call:missed", callId: call.id });
                sendUser(calleeId, { type: "call:missed", callId: call.id });
              }
            } catch (error) { app.log.warn({ err: error }, "Call ring timeout processing failed"); }
            ringingTimers.delete(call.id);
          }, RING_TIMEOUT_MS);
          timer.unref?.();
          ringingTimers.set(call.id, timer);
          return;
        }

        const callId = String(message.callId || "");
        const callResult = await pool.query("SELECT id,caller_id,callee_id,status FROM app_voice_calls WHERE id=$1", [callId]);
        if (!callResult.rowCount) throw new Error("Call session not found.");
        const call = callResult.rows[0];
        const actorId = String(user.id);
        const callerId = String(call.caller_id);
        const calleeId = String(call.callee_id);
        if (actorId !== callerId && actorId !== calleeId) throw new Error("You are not a participant in this call.");
        const peerId = actorId === callerId ? calleeId : callerId;

        if (message.type === "accept" || message.type === "reject") {
          if (actorId !== calleeId || call.status !== "ringing") throw new Error("Only the invited user can answer this ringing call.");
          const next = message.type === "accept" ? "accepted" : "rejected";
          const updated = await pool.query(
            "UPDATE app_voice_calls SET status=$2,answered_at=CASE WHEN $2='accepted' THEN now() ELSE answered_at END,ended_at=CASE WHEN $2='rejected' THEN now() ELSE ended_at END,end_reason=CASE WHEN $2='rejected' THEN 'declined' ELSE end_reason END WHERE id=$1 AND status='ringing' RETURNING id",
            [callId,next]
          );
          if (!updated.rowCount) throw new Error("This call is no longer ringing.");
          const timer = ringingTimers.get(callId); if (timer) clearTimeout(timer); ringingTimers.delete(callId);
          await pool.query("INSERT INTO app_voice_call_events (call_id,actor_id,event_type) VALUES ($1,$2,$3)", [callId,user.id,message.type==="accept"?"accepted":"rejected"]);
          sendUser(peerId, { type: message.type === "accept" ? "call:accepted" : "call:rejected", callId });
          sendUser(actorId, { type: message.type === "accept" ? "call:accepted" : "call:rejected", callId });
          return;
        }

        if (message.type === "end") {
          const updated = await pool.query(
            "UPDATE app_voice_calls SET status='ended',ended_at=now(),end_reason='hangup' WHERE id=$1 AND status IN ('ringing','accepted') RETURNING id",
            [callId]
          );
          if (updated.rowCount) {
            const timer = ringingTimers.get(callId); if (timer) clearTimeout(timer); ringingTimers.delete(callId);
            await pool.query("INSERT INTO app_voice_call_events (call_id,actor_id,event_type) VALUES ($1,$2,'ended')", [callId,user.id]);
            sendUser(peerId, { type: "call:ended", callId });
            sendUser(actorId, { type: "call:ended", callId });
          }
          return;
        }

        if (["offer","answer","ice"].includes(message.type)) {
          if (!["ringing","accepted"].includes(call.status)) throw new Error("Call is no longer active.");
          const signal = validateCallSignal(message.signal, message.type);
          if (!sendUser(peerId, { type: "signal", signalType: message.type, callId, signal })) {
            sendSocket(socket, { type: "peer-disconnected", callId });
          }
          return;
        }
        throw new Error("Unsupported call message.");
      } catch (error) {
        if (error.code === "23505") {
          sendSocket(socket, { type: "call:busy" });
          return;
        }
        sendSocket(socket, { type: "call:error", message: error.statusCode ? String(error.message || "Call operation failed.").slice(0, 180) : "The call could not be completed. Check permissions and connection." });
      }
      });
    });

    socket.on("error", (error) => app.log.debug({ err: error }, "Call signalling socket error"));
    socket.on("close", async () => {
      clearInterval(heartbeat);
      if (!user) return;
      const key = String(user.id);
      const sockets = onlineUsers.get(key);
      if (sockets) {
        sockets.delete(socket);
        if (!sockets.size) {
          onlineUsers.delete(key);
          const departedProfile = onlineUserProfiles.get(key);
          onlineUserProfiles.delete(key);
          for (const [otherId, peers] of onlineUsers) {
            const otherProfile = onlineUserProfiles.get(otherId);
            if (canShareCallPresence(otherProfile, departedProfile)) {
              for (const peer of peers) sendSocket(peer, { type: "presence", userId: key, online: false });
            }
          }
          try {
            const active = await pool.query(
              "UPDATE app_voice_calls SET status='failed',ended_at=now(),end_reason='connection_lost' WHERE status IN ('ringing','accepted') AND (caller_id=$1 OR callee_id=$1) RETURNING id,caller_id,callee_id",
              [user.id]
            );
            for (const call of active.rows) {
              const timer = ringingTimers.get(call.id); if (timer) clearTimeout(timer); ringingTimers.delete(call.id);
              await pool.query("INSERT INTO app_voice_call_events (call_id,actor_id,event_type,metadata) VALUES ($1,$2,'failed',$3::jsonb)", [call.id,user.id,JSON.stringify({ reason: "connection_lost" })]);
              sendUser(String(call.caller_id), { type: "call:failed", callId: call.id, reason: "connection_lost" });
              sendUser(String(call.callee_id), { type: "call:failed", callId: call.id, reason: "connection_lost" });
            }
          } catch (error) { app.log.warn({ err: error }, "Call disconnect cleanup failed"); }
        }
      }
    });
  });
}
