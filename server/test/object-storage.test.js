import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { createObjectStorageAdapter, LocalObjectStorageAdapter, RemoteObjectStorageAdapter } from "../src/object-storage.js";

test("local adapter stores, hashes, reads and deletes an opaque object key", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "wlms-object-store-"));
  try {
    const store = new LocalObjectStorageAdapter(root);
    const result = await store.put("sample.bin", Readable.from(Buffer.from("wildlife")));
    assert.equal(result.size_bytes, 8);
    assert.equal(result.sha256, "33445260df1bc49114eeeda3d7e30ea3b4ac318f5e6bb7ad339e6a5a03be9336");
    assert.equal((await readFile(path.join(root, "sample.bin"))).toString(), "wildlife");
    assert.equal((await store.head("sample.bin")).size_bytes, 8);
    await store.delete("sample.bin");
    await assert.rejects(() => store.head("sample.bin"), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a key collision never deletes an object created by an earlier upload", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "wlms-object-store-collision-"));
  try {
    const store = new LocalObjectStorageAdapter(root);
    await writeFile(path.join(root, "existing.bin"), "keep-existing-evidence");
    await assert.rejects(
      () => store.put("existing.bin", Readable.from("replacement")),
      { code: "EEXIST" }
    );
    assert.equal((await readFile(path.join(root, "existing.bin"))).toString(), "keep-existing-evidence");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("local adapter rejects path traversal", async () => {
  const store = new LocalObjectStorageAdapter("/tmp/wlms-object-store-test");
  assert.throws(() => store.resolveKey("../outside"));
  assert.throws(() => store.resolveKey("nested/file"));
});

test("remote adapter delegates to an injected provider driver", async () => {
  const calls = [];
  const driver = {
    async putObject(input) {
      calls.push(["put", input.key]);
      let size_bytes = 0;
      for await (const chunk of input.body) size_bytes += chunk.length;
      return { size_bytes };
    },
    async getObject(input) { calls.push(["get", input.key]); return Readable.from("abc"); },
    async deleteObject(input) { calls.push(["delete", input.key]); },
    async headObject(input) { calls.push(["head", input.key]); return { size_bytes: 3 }; },
  };
  const store = new RemoteObjectStorageAdapter(driver);
  const uploaded = await store.put("k", Readable.from("abc"));
  assert.equal(uploaded.size_bytes, 3);
  assert.equal(uploaded.sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal((await store.head("k")).provider, "s3-compatible");
  assert.equal((await store.get("k")).readable, true);
  await store.delete("k");
  assert.deepEqual(calls.map((item) => item[0]), ["put", "head", "get", "delete"]);
});

test("factory keeps local as the default and rejects unconfigured remote providers", () => {
  assert.ok(createObjectStorageAdapter({ root: "/tmp/wlms" }) instanceof LocalObjectStorageAdapter);
  assert.throws(() => createObjectStorageAdapter({ provider: "s3-compatible" }), /missing provider driver/);
});

test("remote adapter cleans up a provider object when upload fails after persistence", async () => {
  const objects = new Set();
  const calls = [];
  const driver = {
    async putObject({ key, body }) {
      for await (const _chunk of body) { /* consume upload stream */ }
      objects.add(key);
      throw new Error("provider connection lost after object write");
    },
    async getObject() { return Readable.from(""); },
    async deleteObject({ key }) { calls.push(["delete", key]); objects.delete(key); },
    async headObject() { return { size_bytes: 0 }; },
  };
  const store = new RemoteObjectStorageAdapter(driver);
  await assert.rejects(() => store.put("generated-uuid.jpg", Readable.from("abc")), /provider connection lost/);
  assert.deepEqual(calls, [["delete", "generated-uuid.jpg"]]);
  assert.equal(objects.has("generated-uuid.jpg"), false);
});

test("remote adapter cleans up when provider size metadata is inconsistent", async () => {
  const deleted = [];
  const driver = {
    async putObject({ key, body }) {
      for await (const _chunk of body) { /* consume upload stream */ }
      return { size_bytes: 999 };
    },
    async getObject() { return Readable.from(""); },
    async deleteObject({ key }) { deleted.push(key); },
    async headObject() { return { size_bytes: 0 }; },
  };
  const store = new RemoteObjectStorageAdapter(driver);
  await assert.rejects(() => store.put("generated-uuid.jpg", Readable.from("abc")), /size that does not match/);
  assert.deepEqual(deleted, ["generated-uuid.jpg"]);
});
