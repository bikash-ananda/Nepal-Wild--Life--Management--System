import test from "node:test";
import assert from "node:assert/strict";
import { createMediaTransfer, ResumableMediaAssembler } from "./mediaChunkTransfer.js";

function digest(bytes) {
  let value = 2166136261;
  for (const byte of bytes) value = Math.imul(value ^ byte, 16777619) >>> 0;
  return value.toString(16).padStart(8, "0").repeat(8);
}
const verify = async (bytes, expected) => digest(bytes) === expected;

test("creates bounded binary chunks and a file manifest", async () => {
  const blob = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7])], { type: "image/jpeg" });
  const result = await createMediaTransfer(blob, { transferId: "transfer-0001", chunkSize: 3, sha256: digest });
  assert.equal(result.manifest.chunk_count, 3);
  assert.equal(result.manifest.total_bytes, 7);
  assert.deepEqual(result.chunks.map((chunk) => [...chunk.bytes]), [[1, 2, 3], [4, 5, 6], [7]]);
  assert.equal(result.manifest.content_type, "image/jpeg");
});

test("requires an injected SHA-256 provider and rejects oversized files", async () => {
  const blob = new Blob([new Uint8Array([1])]);
  await assert.rejects(createMediaTransfer(blob, { transferId: "transfer-0002" }), /SHA-256 implementation/);
  await assert.rejects(createMediaTransfer(new Blob([new Uint8Array(10)]), {
    transferId: "transfer-0003", chunkSize: 2, sha256: digest, limits: { maxFileBytes: 5, maxChunkBytes: 4, maxChunks: 10 },
  }), /File size exceeds/);
});

test("accepts out-of-order chunks, suppresses duplicates and resumes missing indexes", async () => {
  const blob = new Blob([new Uint8Array([10, 11, 12, 13, 14, 15, 16])]);
  const transfer = await createMediaTransfer(blob, { transferId: "transfer-0004", chunkSize: 3, sha256: digest });
  const assembler = new ResumableMediaAssembler(transfer.manifest, { verifyChunk: verify, verifyFile: verify });
  assert.deepEqual(assembler.missingIndexes(), [0, 1, 2]);
  assert.equal((await assembler.accept(transfer.chunks[2])).ok, true);
  assert.deepEqual(assembler.missingIndexes(), [0, 1]);
  assert.equal((await assembler.accept(transfer.chunks[2])).duplicate, true);
  assert.equal((await assembler.accept(transfer.chunks[0])).ok, true);
  assert.equal((await assembler.accept(transfer.chunks[1])).ok, true);
  assert.equal(assembler.complete, true);
  assert.deepEqual([...new Uint8Array(await (await assembler.assemble()).arrayBuffer())], [10, 11, 12, 13, 14, 15, 16]);
});

test("rejects wrong transfer, index, length and corrupted chunk", async () => {
  const transfer = await createMediaTransfer(new Blob([new Uint8Array([1, 2, 3, 4])]), {
    transferId: "transfer-0005", chunkSize: 2, sha256: digest,
  });
  const assembler = new ResumableMediaAssembler(transfer.manifest, { verifyChunk: verify, verifyFile: verify });
  assert.equal((await assembler.accept({ ...transfer.chunks[0], transfer_id: "transfer-0006" })).code, "TRANSFER_ID_MISMATCH");
  assert.equal((await assembler.accept({ ...transfer.chunks[0], index: 9 })).code, "INVALID_CHUNK_INDEX");
  assert.equal((await assembler.accept({ ...transfer.chunks[0], bytes: new Uint8Array([1]) })).code, "INVALID_CHUNK_LENGTH_OR_DIGEST");
  assert.equal((await assembler.accept({ ...transfer.chunks[0], bytes: new Uint8Array([9, 9]) })).code, "CHUNK_DIGEST_MISMATCH");
  await assert.rejects(assembler.assemble(), /TRANSFER_INCOMPLETE/);
});

test("enforces transfer expiry and verifies the assembled whole-file digest", async () => {
  const transfer = await createMediaTransfer(new Blob([new Uint8Array([4, 5])]), {
    transferId: "transfer-0007", chunkSize: 2, sha256: digest,
  });
  let clock = Date.now();
  const expired = new ResumableMediaAssembler(transfer.manifest, { now: () => clock, verifyChunk: verify, verifyFile: verify });
  clock = Date.parse(transfer.manifest.expires_at) + 1;
  assert.equal((await expired.accept(transfer.chunks[0])).code, "TRANSFER_EXPIRED");

  const wrongFileVerifier = new ResumableMediaAssembler(transfer.manifest, {
    verifyChunk: verify, verifyFile: async () => false,
  });
  await wrongFileVerifier.accept(transfer.chunks[0]);
  await assert.rejects(wrongFileVerifier.assemble(), /FILE_DIGEST_MISMATCH/);
});
