import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * Storage contract used by media routes. Keys are opaque, server-generated
 * identifiers; callers must never pass user-controlled filesystem paths.
 */
export class ObjectStorageAdapter {
  async put(_key, _body) { throw new Error("ObjectStorageAdapter.put is not implemented"); }
  async get(_key) { throw new Error("ObjectStorageAdapter.get is not implemented"); }
  async delete(_key) { throw new Error("ObjectStorageAdapter.delete is not implemented"); }
  async head(_key) { throw new Error("ObjectStorageAdapter.head is not implemented"); }
}

/** Local adapter for development, tests and backward-compatible deployments. */
export class LocalObjectStorageAdapter extends ObjectStorageAdapter {
  constructor(root) {
    super();
    this.root = path.resolve(root);
  }

  resolveKey(key) {
    const value = String(key || "");
    if (!value || value.includes("\\") || value.includes("/") || value === "." || value === "..") {
      throw new Error("Invalid object key.");
    }
    const resolved = path.resolve(this.root, value);
    if (!resolved.startsWith(this.root + path.sep)) throw new Error("Object key escapes storage root.");
    return resolved;
  }

  async put(key, body) {
    const destination = this.resolveKey(key);
    await mkdir(this.root, { recursive: true });
    const hash = createHash("sha256");
    let sizeBytes = 0;
    let created = false;
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        sizeBytes += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    const output = createWriteStream(destination, { flags: "wx" });
    // Only remove a partial file if this invocation actually created it.
    // In particular, EEXIST must never unlink a pre-existing object.
    output.once("open", () => { created = true; });
    try {
      await pipeline(body, meter, output);
      return { key: String(key), size_bytes: sizeBytes, sha256: hash.digest("hex"), provider: "local" };
    } catch (error) {
      if (created) await unlink(destination).catch(() => {});
      throw error;
    }
  }

  async get(key) {
    return createReadStream(this.resolveKey(key));
  }

  async delete(key) {
    try { await unlink(this.resolveKey(key)); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }

  async head(key) {
    const info = await stat(this.resolveKey(key));
    return { size_bytes: info.size, provider: "local" };
  }
}

/**
 * Adapter for an injected S3-compatible driver. The driver is deliberately
 * supplied by deployment composition so this package does not force a vendor
 * SDK, credentials, bucket, or paid provider into the application.
 *
 * Driver contract:
 *   putObject({ key, body }) -> { size_bytes, sha256? }
 *   getObject({ key }) -> Readable
 *   deleteObject({ key })
 *   headObject({ key }) -> { size_bytes, sha256? }
 */
export class RemoteObjectStorageAdapter extends ObjectStorageAdapter {
  constructor(driver, providerName = "s3-compatible") {
    super();
    for (const method of ["putObject", "getObject", "deleteObject", "headObject"]) {
      if (typeof driver?.[method] !== "function") throw new Error("Object storage driver is missing " + method + ".");
    }
    this.driver = driver;
    this.providerName = providerName;
  }

  async put(key, body) {
    const hash = createHash("sha256");
    let sizeBytes = 0;
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        sizeBytes += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    let putSucceeded = false;
    try {
      const result = await this.driver.putObject({ key: String(key), body: body.pipe(meter) });
      putSucceeded = true;
      const reportedSize = Number(result?.size_bytes);
      if (Number.isFinite(reportedSize) && reportedSize !== sizeBytes) {
        throw new Error("Object storage provider reported a size that does not match the uploaded stream.");
      }
      return { key: String(key), size_bytes: sizeBytes, sha256: hash.digest("hex"), provider: this.providerName };
    } catch (error) {
      // Only delete after a successful put. A rejected put may be a key
      // collision; deleting then could destroy an object that pre-dated us.
      if (putSucceeded) await this.driver.deleteObject({ key: String(key) }).catch(() => {});
      throw error;
    }
  }
  get(key) { return this.driver.getObject({ key: String(key) }); }
  delete(key) { return this.driver.deleteObject({ key: String(key) }); }
  async head(key) {
    const result = await this.driver.headObject({ key: String(key) });
    return { ...result, provider: this.providerName };
  }
}

export function createObjectStorageAdapter({ root, provider = "local", driver = null } = {}) {
  if (provider === "local") return new LocalObjectStorageAdapter(root || "./data/media");
  if (provider === "s3-compatible" && driver) return new RemoteObjectStorageAdapter(driver);
  throw new Error("Unsupported object storage provider or missing provider driver: " + provider);
}
