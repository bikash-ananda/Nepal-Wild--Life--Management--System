import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATION_NAME = /^([0-9]{4,})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;
const MIGRATION_LOCK_ID = 781204261;

export function validateMigrationFilename(filename) {
  const match = MIGRATION_NAME.exec(filename);
  if (!match) throw new Error(`Invalid migration filename: ${filename}`);
  return Number(match[1]);
}

export function migrationChecksum(sql) {
  return createHash("sha256").update(sql, "utf8").digest("hex");
}

export async function runVersionedMigrations(pool, directory = fileURLToPath(new URL("./migrations/", import.meta.url))) {
  const client = await pool.connect();
  let lockAcquired = false;
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
    lockAcquired = true;
    await client.query(`
      CREATE TABLE IF NOT EXISTS wlms_schema_migrations (
        version bigint PRIMARY KEY,
        filename text NOT NULL UNIQUE,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const filenames = (await readdir(directory))
      .filter((name) => name.endsWith(".sql"))
      .sort((left, right) => validateMigrationFilename(left) - validateMigrationFilename(right));
    const seenVersions = new Set();
    const appliedResult = await client.query(
      "SELECT version, filename, checksum FROM wlms_schema_migrations ORDER BY version"
    );
    const applied = new Map(appliedResult.rows.map((row) => [Number(row.version), row]));

    let appliedCount = 0;
    for (const filename of filenames) {
      const version = validateMigrationFilename(filename);
      if (seenVersions.has(version)) throw new Error(`Duplicate migration version: ${version}`);
      seenVersions.add(version);
      const sql = await readFile(path.join(directory, filename), "utf8");
      if (!sql.trim()) throw new Error(`Migration is empty: ${filename}`);
      const checksum = migrationChecksum(sql);
      const previous = applied.get(version);

      if (previous) {
        if (previous.filename !== filename || previous.checksum !== checksum) {
          throw new Error(`Applied migration was modified: ${filename}. Add a new migration instead.`);
        }
        continue;
      }

      const newerApplied = [...applied.keys()].some((existing) => existing > version);
      if (newerApplied) throw new Error(`Out-of-order migration detected: ${filename}`);

      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '60s'");
        await client.query(sql);
        await client.query(
          "INSERT INTO wlms_schema_migrations (version, filename, checksum) VALUES ($1, $2, $3)",
          [version, filename, checksum]
        );
        await client.query("COMMIT");
        appliedCount += 1;
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`Migration failed: ${filename}: ${error.message}`, { cause: error });
      }
    }
    return { applied: appliedCount, pending: 0 };
  } finally {
    if (lockAcquired) {
      try { await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]); } catch {}
    }
    client.release();
  }
}
