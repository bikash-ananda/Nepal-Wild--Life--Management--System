import test from "node:test";
import assert from "node:assert/strict";
import { migrationChecksum, validateMigrationFilename } from "../src/migrations.js";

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
