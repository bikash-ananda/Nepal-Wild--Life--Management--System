import { createReadStream } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const MAX_BACKUP_BYTES = 10 * 1024 * 1024 * 1024;
const FILE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}\.dump$/;
const SHA256 = /^[a-f0-9]{64}$/;

async function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", chunk => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * Verifies integrity of a pre-existing pg_dump custom-format artifact.
 * It does not create backups, run pg_restore, or modify a database.
 */
export async function verifyBackupArtifact({ backupRoot, manifest, expectedDatabase, now = new Date() }) {
  if (!manifest || typeof manifest !== "object") throw new Error("A trusted backup manifest is required.");
  if (manifest.format !== "pg_dump_custom") throw new Error("Unsupported backup format.");
  if (typeof expectedDatabase !== "string" || manifest.database !== expectedDatabase) throw new Error("Backup database identity does not match the expected database.");
  if (typeof manifest.fileName !== "string" || !FILE_NAME.test(manifest.fileName) || manifest.fileName.includes("..")) throw new Error("Backup filename is invalid.");
  if (!Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes < 1 || manifest.sizeBytes > MAX_BACKUP_BYTES) throw new Error("Backup size is outside the permitted bounds.");
  if (typeof manifest.sha256 !== "string" || !SHA256.test(manifest.sha256)) throw new Error("Backup SHA-256 checksum is invalid.");
  const createdAt = Date.parse(manifest.createdAt);
  if (!Number.isFinite(createdAt) || createdAt > now.getTime() + 5 * 60 * 1000) throw new Error("Backup timestamp is invalid or in the future.");
  const root = await realpath(backupRoot);
  const candidate = path.resolve(root, manifest.fileName);
  if (path.dirname(candidate) !== root) throw new Error("Backup path escapes the configured backup directory.");
  const actualPath = await realpath(candidate);
  if (path.dirname(actualPath) !== root) throw new Error("Backup symlink escapes the configured backup directory.");
  const stat = await lstat(actualPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Backup artifact must be a regular file.");
  if (stat.size !== manifest.sizeBytes) throw new Error("Backup file size does not match its manifest.");
  const sha256 = await hashFile(actualPath);
  if (sha256 !== manifest.sha256) throw new Error("Backup checksum does not match its manifest.");
  return { verified: true, database: expectedDatabase, fileName: manifest.fileName, sizeBytes: stat.size, sha256, createdAt: manifest.createdAt, verifiedAt: now.toISOString(), checks: ["manifest_shape", "database_identity", "path_containment", "regular_file", "size_match", "sha256_match"], limitations: ["Integrity verification only; pg_restore listing and isolated restore drill are separate acceptance gates.", "A checksum proves consistency with the supplied manifest, not authenticity unless the manifest is stored in a separately trusted or signed channel."] };
}
