export const MESH_PROTOCOL_VERSION = 1;
export const MESH_PRIORITIES = Object.freeze({ sos: 0, safety: 1, team: 2, routine: 3 });
export const DEFAULT_MESH_LIMITS = Object.freeze({
  maxEnvelopeBytes: 64 * 1024,
  maxCiphertextChars: 48 * 1024,
  maxHopCount: 8,
  maxPathLength: 9,
  maxTtlMs: 24 * 60 * 60 * 1000,
});

const ID_PATTERN = /^[A-Za-z0-9:_-]{8,128}$/;
const ALLOWED_DESTINATIONS = new Set(["device", "team", "broadcast"]);
const ALLOWED_PRIORITIES = new Set(Object.keys(MESH_PRIORITIES));

function parseTime(value) {
  const parsed = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function byteLength(value) {
  return new TextEncoder().encode(value).byteLength;
}

/**
 * Validate the transport-neutral, signed/encrypted envelope and its mutable
 * relay metadata. Signature verification is deliberately injected from a
 * reviewed native crypto implementation; this module does not implement crypto.
 */
export function validateMeshFrame(frame, {
  now = Date.now(),
  limits = DEFAULT_MESH_LIMITS,
  verifySignature,
} = {}) {
  if (!frame || typeof frame !== "object" || !frame.envelope || !frame.relay) {
    return { ok: false, code: "MALFORMED_FRAME" };
  }
  const { envelope, relay } = frame;
  if (envelope.protocol_version !== MESH_PROTOCOL_VERSION) return { ok: false, code: "UNSUPPORTED_VERSION" };
  if (!ID_PATTERN.test(String(envelope.message_id || "")) || !ID_PATTERN.test(String(envelope.origin_device_id || ""))) {
    return { ok: false, code: "INVALID_ID" };
  }
  if (!envelope.destination || !ALLOWED_DESTINATIONS.has(envelope.destination.type)) return { ok: false, code: "INVALID_DESTINATION" };
  if (envelope.destination.type !== "broadcast" && !ID_PATTERN.test(String(envelope.destination.id || ""))) return { ok: false, code: "INVALID_DESTINATION_ID" };
  if (!ALLOWED_PRIORITIES.has(envelope.priority)) return { ok: false, code: "INVALID_PRIORITY" };
  if (typeof envelope.ciphertext !== "string" || !envelope.ciphertext.length || envelope.ciphertext.length > limits.maxCiphertextChars) {
    return { ok: false, code: "INVALID_CIPHERTEXT" };
  }
  if (typeof envelope.signature !== "string" || !envelope.signature.length || typeof envelope.signing_key_id !== "string" || !envelope.signing_key_id) {
    return { ok: false, code: "MISSING_AUTHENTICATION" };
  }
  const createdAt = parseTime(envelope.created_at);
  const expiresAt = parseTime(envelope.expires_at);
  if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt) || expiresAt <= createdAt || expiresAt <= now) {
    return { ok: false, code: "EXPIRED_OR_INVALID_TIME" };
  }
  if (expiresAt - createdAt > limits.maxTtlMs || createdAt > now + 5 * 60 * 1000) return { ok: false, code: "INVALID_TTL" };
  if (!Number.isInteger(relay.remaining_hops) || relay.remaining_hops < 0 || relay.remaining_hops > limits.maxHopCount) {
    return { ok: false, code: "INVALID_HOP_LIMIT" };
  }
  if (!Array.isArray(relay.visited_device_ids) || relay.visited_device_ids.length > limits.maxPathLength) {
    return { ok: false, code: "INVALID_RELAY_PATH" };
  }
  if (relay.visited_device_ids.some((id) => !ID_PATTERN.test(String(id))) ||
      new Set(relay.visited_device_ids).size !== relay.visited_device_ids.length ||
      relay.visited_device_ids.includes(envelope.origin_device_id)) {
    return { ok: false, code: "INVALID_RELAY_PATH" };
  }
  if (byteLength(JSON.stringify(frame)) > limits.maxEnvelopeBytes) return { ok: false, code: "FRAME_TOO_LARGE" };
  if (typeof verifySignature !== "function") return { ok: false, code: "VERIFIER_REQUIRED" };
  let authenticated = false;
  try { authenticated = verifySignature(envelope) === true; } catch { authenticated = false; }
  if (!authenticated) return { ok: false, code: "SIGNATURE_INVALID" };
  return { ok: true };
}

/**
 * Decide local delivery/forwarding. This is a bounded flooding primitive,
 * not a full route-discovery protocol. The signed envelope stays immutable;
 * per-hop forwarding metadata is carried separately.
 */
export function routeMeshFrame(frame, {
  localDeviceId,
  localTeamIds = [],
  seenMessageIds,
  now = Date.now(),
  verifySignature,
  limits = DEFAULT_MESH_LIMITS,
} = {}) {
  const validation = validateMeshFrame(frame, { now, verifySignature, limits });
  if (!validation.ok) return { action: "drop", reason: validation.code };
  if (!ID_PATTERN.test(String(localDeviceId || ""))) return { action: "drop", reason: "LOCAL_DEVICE_ID_REQUIRED" };
  if (frame.relay.visited_device_ids.includes(localDeviceId)) return { action: "drop", reason: "LOOP_DETECTED" };
  if (seenMessageIds?.has(frame.envelope.message_id)) return { action: "drop", reason: "DUPLICATE" };
  seenMessageIds?.add(frame.envelope.message_id);

  const { destination } = frame.envelope;
  const deliver = destination.type === "broadcast" ||
    (destination.type === "device" && destination.id === localDeviceId) ||
    (destination.type === "team" && localTeamIds.includes(destination.id));

  if (frame.relay.remaining_hops === 0 || frame.relay.visited_device_ids.length >= limits.maxPathLength) {
    return deliver ? { action: "deliver", envelope: frame.envelope, forward: false } : { action: "drop", reason: "HOP_LIMIT_REACHED" };
  }

  const forwarded = {
    envelope: frame.envelope,
    relay: {
      remaining_hops: frame.relay.remaining_hops - 1,
      visited_device_ids: [...frame.relay.visited_device_ids, localDeviceId],
    },
  };
  if (deliver) return { action: "deliver_and_forward", envelope: frame.envelope, forwarded };
  return { action: "forward", forwarded };
}

export class BoundedMeshQueue {
  #items = new Map();
  constructor({ maxItems = 200, maxBytes = 2 * 1024 * 1024, now = () => Date.now() } = {}) {
    if (!Number.isInteger(maxItems) || maxItems < 1 || !Number.isFinite(maxBytes) || maxBytes < 1) throw new Error("Valid mesh queue limits are required.");
    this.maxItems = maxItems;
    this.maxBytes = maxBytes;
    this.now = now;
  }
  get size() { return this.#items.size; }
  get bytes() { return [...this.#items.values()].reduce((sum, item) => sum + item.bytes, 0); }
  pruneExpired() {
    const now = this.now();
    for (const [id, item] of this.#items) if (item.expires_at <= now) this.#items.delete(id);
  }
  enqueue(frame) {
    this.pruneExpired();
    const id = frame?.envelope?.message_id;
    const expiresAt = parseTime(frame?.envelope?.expires_at);
    if (!id || !Number.isFinite(expiresAt) || expiresAt <= this.now()) return { ok: false, code: "INVALID_OR_EXPIRED" };
    if (this.#items.has(id)) return { ok: true, duplicate: true };
    const bytes = byteLength(JSON.stringify(frame));
    if (bytes > this.maxBytes) return { ok: false, code: "ITEM_TOO_LARGE" };
    if (this.#items.size >= this.maxItems || this.bytes + bytes > this.maxBytes) return { ok: false, code: "QUEUE_FULL" };
    this.#items.set(id, { frame, bytes, expires_at: expiresAt, priority: MESH_PRIORITIES[frame.envelope.priority] ?? MESH_PRIORITIES.routine, created_at: parseTime(frame.envelope.created_at) || this.now() });
    return { ok: true, duplicate: false };
  }
  drain(limit = 20) {
    this.pruneExpired();
    return [...this.#items.values()]
      .sort((a, b) => a.priority - b.priority || a.created_at - b.created_at)
      .slice(0, Math.max(0, limit))
      .map((item) => item.frame);
  }
  acknowledge(messageId) { return this.#items.delete(messageId); }
}
