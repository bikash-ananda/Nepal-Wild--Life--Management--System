import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  migrationChecksum,
  runVersionedMigrations,
  validateMigrationFilename,
} from "../src/migrations.js";
import { provisionAppRuntimeRole, provisionDbaObserverRole } from "../src/db.js";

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

test("runner reports zero newly applied migrations when the ledger is already current", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "wlms-migrations-"));
  const directory = path.join(root, "migrations");
  await mkdir(directory);
  const sql = "SELECT 1;";
  await writeFile(path.join(directory, "0001_initial_check.sql"), sql);
  const state = {
    rows: [{ version: 1, filename: "0001_initial_check.sql", checksum: migrationChecksum(sql) }],
  };
  const client = {
    async query(statement) {
      if (statement.includes("SELECT version, filename, checksum")) return { rows: state.rows };
      return { rows: [] };
    },
    release() {},
  };
  try {
    const result = await runVersionedMigrations({ async connect() { return client; } }, directory);
    assert.deepEqual(result, { applied: 0, pending: 0 });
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

test("runtime role provisioning validates separate credentials before connecting", async () => {
  let connected = false;
  const pool = { async connect() { connected = true; throw new Error("unexpected connection"); } };
  await assert.rejects(
    () => provisionAppRuntimeRole(pool, { username: "WLMS-APP", password: "x".repeat(40) }),
    /lowercase PostgreSQL role identifier/
  );
  await assert.rejects(
    () => provisionAppRuntimeRole(pool, { username: "wlms_app_runtime", password: "short" }),
    /at least 32 characters/
  );
  assert.equal(connected, false);
});

test("runtime role provisioning uses safely quoted SQL and least-privilege grants", async () => {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql: sql.trim(), values });
      if (sql.includes("SELECT current_user")) {
        return { rows: [{ owner: "wildlife", database_name: "nepal_wildlife" }] };
      }
      if (sql.includes("SELECT 1 FROM pg_roles")) return { rows: [], rowCount: 0 };
      if (sql.includes("SELECT format(")) {
        let statement = "FORMATTED_DDL";
        if (sql.includes("CREATE ROLE")) statement = "CREATE ROLE SAFE_IDENTIFIER";
        else if (sql.includes("GRANT CONNECT")) statement = "GRANT CONNECT";
        else if (sql.includes("GRANT USAGE ON SCHEMA")) statement = "GRANT SCHEMA USAGE";
        else if (sql.includes("REVOKE CREATE")) statement = "REVOKE SCHEMA CREATE";
        else if (sql.includes("GRANT SELECT, INSERT")) statement = "GRANT TABLE DML";
        else if (sql.includes("GRANT USAGE, SELECT ON ALL SEQUENCES")) statement = "GRANT SEQUENCE USAGE";
        else if (sql.includes("ALTER DEFAULT PRIVILEGES") && sql.includes("ON TABLES")) statement = "DEFAULT TABLE DML";
        else if (sql.includes("ALTER DEFAULT PRIVILEGES") && sql.includes("ON SEQUENCES")) statement = "DEFAULT SEQUENCE USAGE";
        else if (sql.includes("REVOKE UPDATE, DELETE")) statement = "REVOKE AUDIT MUTATION";
        else if (sql.includes("REVOKE ALL ON TABLE")) statement = "REVOKE DBA TABLES";
        return { rows: [{ statement }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = { async connect() { return client; } };
  const result = await provisionAppRuntimeRole(pool, {
    username: "wlms_app_runtime",
    password: "a'.*; SELECT pg_sleep(9);".padEnd(40, "x"),
  });
  assert.deepEqual(result, {
    username: "wlms_app_runtime",
    owner: "wildlife",
    databaseName: "nepal_wildlife",
    created: true,
  });
  assert.ok(statements.some((entry) => entry.sql === "BEGIN"));
  assert.ok(statements.some((entry) => entry.sql === "COMMIT"));
  const create = statements.find((entry) => entry.sql.includes("SELECT format('CREATE ROLE"));
  assert.deepEqual(create.values, ["wlms_app_runtime", "a'.*; SELECT pg_sleep(9);".padEnd(40, "x")]);
  assert.ok(statements.some((entry) => entry.sql.includes("NO SUPERUSER") || entry.sql.includes("NOSUPERUSER")));
  assert.ok(statements.some((entry) => entry.sql.includes("ALTER DEFAULT PRIVILEGES") && entry.values[0] === "wildlife"));
  assert.ok(statements.some((entry) => entry.sql.includes("REVOKE CREATE ON SCHEMA public")));
  assert.ok(statements.some((entry) => entry.sql.includes("REVOKE UPDATE, DELETE ON TABLE audit_events")));
  assert.ok(statements.some((entry) => entry.sql.includes("REVOKE ALL ON TABLE dba_agent_runs")));
});

test("runtime role provisioning rejects the database owner identity", async () => {
  const client = {
    async query(sql) {
      if (sql.includes("SELECT current_user")) return { rows: [{ owner: "wlms_app_runtime", database_name: "nepal_wildlife" }] };
      return { rows: [] };
    },
    release() {},
  };
  const pool = { async connect() { return client; } };
  await assert.rejects(
    () => provisionAppRuntimeRole(pool, { username: "wlms_app_runtime", password: "a".repeat(40) }),
    /distinct from the database owner/
  );
});

test("DBA observer role provisioning requires a distinct identity and observer group", async () => {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql: sql.trim(), values });
      if (sql.includes("SELECT current_user")) return { rows: [{ owner: "wildlife", database_name: "nepal_wildlife" }] };
      if (sql.includes("SELECT 1 FROM pg_roles WHERE rolname = 'wlms_dba_observer_ro'")) return { rows: [{ ok: 1 }], rowCount: 1 };
      if (sql.includes("SELECT 1 FROM pg_roles WHERE rolname = $1")) return { rows: [], rowCount: 0 };
      if (sql.includes("SELECT format(")) {
        let statement = "FORMATTED_DDL";
        if (sql.includes("CREATE ROLE")) statement = "CREATE ROLE SAFE_OBSERVER";
        else if (sql.includes("GRANT CONNECT")) statement = "GRANT CONNECT";
        else if (sql.includes("GRANT %I TO %I")) statement = "GRANT OBSERVER GROUP";
        return { rows: [{ statement }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = { async connect() { return client; } };
  await assert.rejects(
    () => provisionDbaObserverRole(pool, { username: "wlms_app_runtime", password: "x".repeat(40), appUsername: "wlms_app_runtime" }),
    /distinct from the application runtime role/
  );
  const result = await provisionDbaObserverRole(pool, {
    username: "wlms_dba_observer", password: "o".repeat(40), appUsername: "wlms_app_runtime",
  });
  assert.deepEqual(result, {
    username: "wlms_dba_observer", group: "wlms_dba_observer_ro",
    databaseName: "nepal_wildlife", created: true,
  });
  assert.ok(statements.some(entry => entry.sql === "BEGIN"));
  assert.ok(statements.some(entry => entry.sql === "COMMIT"));
  assert.ok(statements.some(entry => entry.sql === "GRANT OBSERVER GROUP"));
  const create = statements.find(entry => entry.sql.includes("SELECT format('CREATE ROLE"));
  assert.deepEqual(create.values, ["wlms_dba_observer", "o".repeat(40)]);
});
