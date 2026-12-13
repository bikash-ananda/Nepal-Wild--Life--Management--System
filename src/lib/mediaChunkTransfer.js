const TRANSFER_ID_PATTERN = /^[A-Za-z0-9:_-]{8,128}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

export const DEFAULT_MEDIA_TRANSFER_LIMITS = Object.freeze({
  maxFileBytes: 25 * 1024 * 1024,
  maxChunkBytes: 256 * 1024,
  maxChunks: 2048,
});

function validDigest(value) {
  return typeof value === "string" && SHA256_PATTERN.test(value);
}

function validManifest(manifest, limits) {
  if (!manifest || typeof manifest !== "object") return "INVALID_MANIFEST";
  if (!TRANSFER_ID_PATTERN.test(String(manifest.transfer_id || ""))) return "INVALID_TRANSFER_ID";
  if (!Number.isSafeInteger(manifest.total_bytes) || manifest.total_bytes < 1 || manifest.total_bytes > limits.maxFileBytes) return "INVALID_FILE_SIZE";
  if (!Number.isSafeInteger(manifest.chunk_size) || manifest.chunk_size < 1 || manifest.chunk_size > limits.maxChunkBytes) return "INVALID_CHUNK_SIZE";
  const expectedCount = Math.ceil(manifest.total_bytes / manifest.chunk_size);
  if (!Number.isSafeInteger(manifest.chunk_count) || manifest.chunk_count !== expectedCount || expectedCount > limits.maxChunks) return "INVALID_CHUNK_COUNT";
  if (!validDigest(manifest.sha256)) return "INVALID_FILE_DIGEST";
  if (typeof manifest.content_type !== "string" || manifest.content_type.length > 128) return "INVALID_CONTENT_TYPE";
  if (!Number.isFinite(Date.parse(manifest.expires_at)) || Date.parse(manifest.expires_at) <= Date.now()) return "TRANSFER_EXPIRED";
  return null;
}

/**
 * Split a Blob into independently verifiable binary chunks.
 * sha256(bytes) must be backed by a reviewed platform crypto implementation.
 */
export async function createMediaTransfer(blob, {
  transferId,
  chunkSize = 128 * 1024,
  expiresAt,
  sha256,
  limits = DEFAULT_MEDIA_TRANSFER_LIMITS,
} = {}) {
  if (!(blob instanceof Blob)) throw new Error("A Blob is required.");
  if (!TRANSFER_ID_PATTERN.test(String(transferId || ""))) throw new Error("A valid transfer ID is required.");
  if (typeof sha256 !== "function") throw new Error("A SHA-256 implementation is required.");
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > limits.maxChunkBytes) throw new Error("Chunk size exceeds transfer limits.");
  if (blob.size < 1 || blob.size > limits.maxFileBytes) throw new Error("File size exceeds transfer limits.");
  const chunkCount = Math.ceil(blob.size / chunkSize);
  if (chunkCount > limits.maxChunks) throw new Error("Chunk count exceeds transfer limits.");
  const chunks = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const bytes = new Uint8Array(await blob.slice(index * chunkSize, Math.min(blob.size, (index + 1) * chunkSize)).arrayBuffer());
    const digest = await sha256(bytes);
    if (!validDigest(digest)) throw new Error("SHA-256 provider returned an invalid digest.");
    chunks.push({ transfer_id: transferId, index, bytes, sha256: digest });
  }
  const wholeDigest = await sha256(new Uint8Array(await blob.arrayBuffer()));
  if (!validDigest(wholeDigest)) throw new Error("SHA-256 provider returned an invalid file digest.");
  const manifest = {
    protocol_version: 1,
    transfer_id: transferId,
    total_bytes: blob.size,
    chunk_size: chunkSize,
    chunk_count: chunkCount,
    sha256: wholeDigest,
    content_type: blob.type || "application/octet-stream",
    expires_at: new Date(expiresAt || Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  };
  const error = validManifest(manifest, limits);
  if (error) throw new Error(error);
  return { manifest, chunks };
}

/**
 * Receive chunks out of order, verify each before accepting, and expose
 * missing indexes for resume. Persistence is injected by the native host in
 * a later phase; this in-memory implementation is deliberately not durable.
 */
export class ResumableMediaAssembler {
  #chunks = new Map();
  #receivedBytes = 0;
  constructor(manifest, {
    now = () => Date.now(),
    verifyChunk,
    verifyFile,
    limits = DEFAULT_MEDIA_TRANSFER_LIMITS,
  } = {}) {
    const error = validManifest(manifest, limits);
    if (error) throw new Error(error);
    if (typeof verifyChunk !== "function" || typeof verifyFile !== "function") {
      throw new Error("Chunk and whole-file digest verifiers are required.");
    }
    this.manifest = Object.freeze({ ...manifest });
    this.now = now;
    this.verifyChunk = verifyChunk;
    this.verifyFile = verifyFile;
    this.limits = limits;
  }
  get receivedCount() { return this.#chunks.size; }
  get receivedBytes() { return this.#receivedBytes; }
  get complete() { return this.#chunks.size === this.manifest.chunk_count; }
  missingIndexes() {
    const missing = [];
    for (let i = 0; i < this.manifest.chunk_count; i += 1) if (!this.#chunks.has(i)) missing.push(i);
    return missing;
  }
  async accept(chunk) {
    if (Date.parse(this.manifest.expires_at) <= this.now()) return { ok: false, code: "TRANSFER_EXPIRED" };
    if (!chunk || chunk.transfer_id !== this.manifest.transfer_id) return { ok: false, code: "TRANSFER_ID_MISMATCH" };
    if (!Number.isSafeInteger(chunk.index) || chunk.index < 0 || chunk.index >= this.manifest.chunk_count) return { ok: false, code: "INVALID_CHUNK_INDEX" };
    if (!(chunk.bytes instanceof Uint8Array)) return { ok: false, code: "INVALID_CHUNK_BYTES" };
    const expectedLength = chunk.index === this.manifest.chunk_count - 1
      ? this.manifest.total_bytes - chunk.index * this.manifest.chunk_size
      : this.manifest.chunk_size;
    if (chunk.bytes.byteLength !== expectedLength || !validDigest(chunk.sha256)) return { ok: false, code: "INVALID_CHUNK_LENGTH_OR_DIGEST" };
    if (this.#chunks.has(chunk.index)) return { ok: true, duplicate: true };
    if (await this.verifyChunk(chunk.bytes, chunk.sha256) !== true) return { ok: false, code: "CHUNK_DIGEST_MISMATCH" };
    this.#chunks.set(chunk.index, new Uint8Array(chunk.bytes));
    this.#receivedBytes += chunk.bytes.byteLength;
    return { ok: true, duplicate: false, received_count: this.receivedCount, chunk_count: this.manifest.chunk_count };
  }
  async assemble() {
    if (Date.parse(this.manifest.expires_at) <= this.now()) throw new Error("TRANSFER_EXPIRED");
    if (!this.complete || this.#receivedBytes !== this.manifest.total_bytes) throw new Error("TRANSFER_INCOMPLETE");
    const output = new Uint8Array(this.manifest.total_bytes);
    let offset = 0;
    for (let i = 0; i < this.manifest.chunk_count; i += 1) {
      const bytes = this.#chunks.get(i);
      output.set(bytes, offset);
      offset += bytes.byteLength;
    }
    if (await this.verifyFile(output, this.manifest.sha256) !== true) throw new Error("FILE_DIGEST_MISMATCH");
    return new Blob([output], { type: this.manifest.content_type });
  }
}
