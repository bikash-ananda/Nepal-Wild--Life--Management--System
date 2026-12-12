import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { migrationChecksum, runVersionedMigrations, validateMigrationFilename } from "../src/migrations.js";

test("accepts ordered SQL migration filenames", () => {
  assert.equal(validateMigrationFilename("0001_create_agent_tables.sql"), 1);
  assert.equal(validateMigrationFilename("20261212_add_diagnostics.sql"), 20261212);
});

test("rejects ambiguous or unsafe migration filenames", () => {
  for (const filename of ["1_init.sql", "0001-init.sql", "../0001_init.sql", "0001_Init.sql", "0001_init.js"]) {
    assert.throws(() => validateMigrationFilename(filename));
  }
});

test("migration checksums are stable SHA-256 fingerprints", () => {
  assert.equal(migrationChecksum("SELECT 1;"), migrationChecksum("SELECT 1;"));
  assert.notEqual(migrationChecksum("SELECT 1;"), migrationChecksum("SELECT 2;"));
  assert.match(migrationChecksum("SELECT 1;"), /^[a-f0-9]{64}$/);
});

test("runner applies a migration once under an advisory lock and records its checksum", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "wlms-migrations-"));
  const directory = path.join(root, "migrations");
  await mkdir(directory);
  const sql = "CREATE TABLE migration_test (id integer PRIMARY KEY);";
  await writeFile(path.join(directory, "0001_create_test_table.sql"), sql);
  const state = { rows: [], statements: [], released: false };
  const client = {
    async query(statement, values = []) {
      state.statements.push(statement.trim());
      if (statement.includes("SELECT version, filename, checksum")) return { rows: state.rows };
      if (statement.includes("INSERT INTO wlms_schema_migrations")) {
        state.rows.push({ version: values[0], filename: values[1], checksum: values[2] });
      }
      return { rows: [] };
    },
    release() { state.released = true; },
  };
  const pool = { async connect() { return client; } };

  try {
    const result = await runVersionedMigrations(pool, directory);
    assert.deepEqual(result, { applied: 1, pending: 0 });
    assert.equal(state.rows.length, 1);
    assert.equal(state.rows[0].checksum, migrationChecksum(sql));
    assert.ok(state.statements.includes("BEGIN"));
    assert.ok(state.statements.includes("COMMIT"));
    assert.ok(state.statements.some((statement) => statement.includes("pg_advisory_unlock")));
    assert.equal(state.released, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runner refuses to silently modify an already-applied migration", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "wlms-migrations-"));
  const directory = path.join(root, "migrations");
  await mkdir(directory);
  await writeFile(path.join(directory, "0001_create_test_table.sql"), "SELECT 2;");
  const state = {
    rows: [{ version: 1, filename: "0001_create_test_table.sql", checksum: migrationChecksum("SELECT 1;") }],
    released: false,
  };
  const client = {
    async query(statement) {
      if (statement.includes("SELECT version, filename, checksum")) return { rows: state.rows };
      return { rows: [] };
    },
    release() { state.released = true; },
  };
  const pool = { async connect() { return client; } };

  try {
    await assert.rejects(() => runVersionedMigrations(pool, directory), /Applied migration was modified/);
    assert.equal(state.released, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
