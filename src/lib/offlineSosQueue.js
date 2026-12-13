const DB_NAME = "nepal-wildlife-field-capture";
const DB_VERSION = 2;
const STORE = "sos_envelopes";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function openSosDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error("Durable offline storage is unavailable."));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("captures")) db.createObjectStore("captures", { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "eventId" });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error || new Error("Could not open WLMS offline storage."));
    request.onblocked = () => reject(new Error("Close older WLMS tabs to upgrade offline storage."));
  });
}

function transaction(db, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let result;
    let requestError = null;
    try {
      const request = action(tx.objectStore(STORE));
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => { requestError = request.error || new Error("Offline SOS storage operation failed."); };
    } catch (error) {
      try { tx.abort(); } catch {}
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(requestError || tx.error || new Error("Offline SOS storage transaction aborted."));
    tx.onerror = () => { requestError ||= tx.error || new Error("Offline SOS storage transaction failed."); };
  });
}

export function normalizeEncryptedSosEnvelope(value) {
  if (!value || typeof value !== "object" || !UUID.test(String(value.eventId || "")) ||
      !/^[A-Za-z0-9:_-]{1,128}$/.test(String(value.teamId || "")) ||
      !UUID.test(String(value.deviceId || "")) || !UUID.test(String(value.keyId || "")) ||
      !Number.isSafeInteger(Number(value.keyVersion)) || Number(value.keyVersion) < 1 ||
      typeof value.ciphertext !== "string" || !value.ciphertext.length || value.ciphertext.length > 22000 ||
      typeof value.signature !== "string" || !value.signature.length || value.signature.length > 256 ||
      !Number.isFinite(Date.parse(value.occurredAt)) || !Number.isFinite(Date.parse(value.expiresAt))) {
    throw new Error("A complete encrypted SOS envelope is required.");
  }
  if ("message" in value || "plaintext" in value || "location" in value) {
    throw new Error("Only ciphertext may be persisted in the offline SOS queue.");
  }
  const occurred = Date.parse(value.occurredAt);
  const expires = Date.parse(value.expiresAt);
  if (expires <= occurred || expires - occurred > 24 * 60 * 60 * 1000) {
    throw new Error("SOS expiry must be within 24 hours of its creation time.");
  }
  return {
    eventId: value.eventId,
    teamId: value.teamId,
    deviceId: value.deviceId,
    keyId: value.keyId,
    keyVersion: Number(value.keyVersion),
    occurredAt: new Date(occurred).toISOString(),
    expiresAt: new Date(expires).toISOString(),
    ciphertext: value.ciphertext,
    signature: value.signature,
    status: "queued",
    attempts: 0,
    createdAt: new Date().toISOString(),
    lastError: "",
    serverReceipt: null,
  };
}

export async function enqueueEncryptedSos(envelope) {
  const item = normalizeEncryptedSosEnvelope(envelope);
  const db = await openSosDb();
  try {
    const existing = await transaction(db, "readonly", (store) => store.get(item.eventId));
    if (existing) {
      if (existing.ciphertext !== item.ciphertext) throw new Error("SOS event ID already exists with different ciphertext.");
      return { ...existing, duplicate: true };
    }
    await transaction(db, "readwrite", (store) => store.add(item));
    return { ...item, duplicate: false };
  } finally { db.close(); }
}

export async function listSosQueue() {
  const db = await openSosDb();
  try {
    return await transaction(db, "readonly", (store) => store.getAll());
  } finally { db.close(); }
}

async function sha256Base64(value) {
  const binary = atob(value);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function sosReceiptMatches(receipt, item, ciphertextSha256) {
  return Boolean(receipt && receipt.eventId === item.eventId &&
    receipt.ciphertextSha256 === ciphertextSha256 &&
    ["server_accepted", "human_acknowledged"].includes(receipt.status));
}

export async function syncSosQueue({ client, online = globalThis.navigator?.onLine === true } = {}) {
  if (!client?.sos?.submit || !client?.sos?.receipt) throw new Error("A WLMS SOS API client is required.");
  if (!online) return { sent: 0, retained: 0, offline: true };
  const items = await listSosQueue();
  let sent = 0;
  let retained = 0;
  for (const item of items.filter((entry) => ["queued", "retry"].includes(entry.status))) {
    if (Date.parse(item.expiresAt) <= Date.now()) {
      const db = await openSosDb();
      try { await transaction(db, "readwrite", (store) => store.put({ ...item, status: "expired", ciphertext: null, signature: null })); }
      finally { db.close(); }
      continue;
    }
    try {
      const ciphertextSha256 = await sha256Base64(item.ciphertext);
      await client.sos.submit({
        eventId: item.eventId, teamId: item.teamId, deviceId: item.deviceId,
        keyId: item.keyId, keyVersion: item.keyVersion,
        occurredAt: item.occurredAt, expiresAt: item.expiresAt,
        ciphertext: item.ciphertext, signature: item.signature,
      });
      const result = await client.sos.receipt(item.eventId);
      const receipt = result?.receipt;
      if (!sosReceiptMatches(receipt, item, ciphertextSha256)) {
        throw new Error("Server receipt did not match the SOS event and ciphertext.");
      }
      const db = await openSosDb();
      try {
        await transaction(db, "readwrite", (store) => store.put({
          ...item,
          status: receipt.status,
          ciphertext: null,
          signature: null,
          serverReceipt: receipt,
          lastError: "",
        }));
      } finally { db.close(); }
      sent += 1;
    } catch (error) {
      const db = await openSosDb();
      try {
        await transaction(db, "readwrite", (store) => store.put({
          ...item, status: "retry", attempts: Number(item.attempts || 0) + 1,
          lastError: String(error?.message || "SOS delivery failed").slice(0, 240),
        }));
      } finally { db.close(); }
      retained += 1;
    }
  }
  return { sent, retained, offline: false };
}

export async function refreshSosReceipt(eventId, client) {
  if (!client?.sos?.receipt) throw new Error("A WLMS SOS API client is required.");
  if (!UUID.test(String(eventId || ""))) throw new Error("Invalid SOS event identifier.");
  const result = await client.sos.receipt(eventId);
  const db = await openSosDb();
  try {
    const item = await transaction(db, "readonly", (store) => store.get(eventId));
    if (!item) return result.receipt;
    await transaction(db, "readwrite", (store) => store.put({ ...item, status: result.receipt.status, serverReceipt: result.receipt }));
    return result.receipt;
  } finally { db.close(); }
}
