import pg from "pg";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { runVersionedMigrations } from "./migrations.js";

const { Pool } = pg;

export const mediaRoot = path.resolve(process.env.MEDIA_ROOT || "./data/media");
export const pool = new Pool({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || "nepal_wildlife",
  user: process.env.PGUSER || "wildlife",
  password: process.env.PGPASSWORD || "wildlife-dev-only",
  max: Number(process.env.PGPOOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

export async function migrate() {
  // This function must run only in the one-shot migrator container using the
  // database owner identity. The API runtime identity must never run DDL.
  const sql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
  await pool.query(sql);
  await runVersionedMigrations(pool);
  await mkdir(mediaRoot, { recursive: true });
}

function assertRuntimeCredentials(username, password) {
  if (typeof username !== "string" || !/^[a-z][a-z0-9_]{2,62}$/.test(username)) {
    throw new Error("WLMS_APP_USER must be a lowercase PostgreSQL role identifier (3-63 characters).");
  }
  if (typeof password !== "string" || password.length < 32) {
    throw new Error("WLMS_APP_PASSWORD must contain at least 32 characters.");
  }
}

async function executeFormatted(client, formatSql, values) {
  const result = await client.query(formatSql, values);
  const statement = result.rows?.[0]?.statement;
  if (typeof statement !== "string" || !statement) throw new Error("Could not safely construct database role statement.");
  await client.query(statement);
}

export async function provisionAppRuntimeRole(databasePool, { username, password }) {
  assertRuntimeCredentials(username, password);
  const client = await databasePool.connect();
  let inTransaction = false;
  try {
    await client.query("BEGIN");
    inTransaction = true;
    const identity = await client.query("SELECT current_user AS owner, current_database() AS database_name");
    const owner = identity.rows[0]?.owner;
    const databaseName = identity.rows[0]?.database_name;
    if (!owner || !databaseName || username === owner || username === "postgres") {
      throw new Error("Application runtime role must be distinct from the database owner.");
    }

    const existing = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [username]);
    const roleSql = existing.rowCount
      ? "SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS', $1::text, $2::text) AS statement"
      : "SELECT format('CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS', $1::text, $2::text) AS statement";
    await executeFormatted(client, roleSql, [username, password]);

    await executeFormatted(client,
      "SELECT format('GRANT CONNECT ON DATABASE %I TO %I', $1::text, $2::text) AS statement",
      [databaseName, username]);
    await executeFormatted(client,
      "SELECT format('GRANT USAGE ON SCHEMA public TO %I', $1::text) AS statement",
      [username]);
    await executeFormatted(client,
      "SELECT format('REVOKE CREATE ON SCHEMA public FROM %I', $1::text) AS statement",
      [username]);
    await executeFormatted(client,
      "SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', $1::text) AS statement",
      [username]);
    await executeFormatted(client,
      "SELECT format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', $1::text) AS statement",
      [username]);
    await executeFormatted(client,
      "SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', $1::text, $2::text) AS statement",
      [owner, username]);
    await executeFormatted(client,
      "SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', $1::text, $2::text) AS statement",
      [owner, username]);
    // Audit evidence is append-only for the application identity. DBA-agent
    // control tables and the migration ledger remain owner-only.
    await executeFormatted(client,
      "SELECT format('REVOKE UPDATE, DELETE ON TABLE audit_events FROM %I', $1::text) AS statement",
      [username]);
    await executeFormatted(client,
      "SELECT format('REVOKE ALL ON TABLE dba_agent_runs, dba_agent_findings, dba_agent_approvals, dba_agent_audit, wlms_schema_migrations FROM %I', $1::text) AS statement",
      [username]);

    await client.query("COMMIT");
    inTransaction = false;
    return { username, owner, databaseName, created: existing.rowCount === 0 };
  } catch (error) {
    if (inTransaction) {
      try { await client.query("ROLLBACK"); } catch {}
    }
    throw error;
  } finally {
    client.release();
  }
}


/**
 * Provision a dedicated LOGIN identity for the aggregate-only DBA observer.
 * Its only inherited privileges come from wlms_dba_observer_ro, created by
 * migration 0002. It must never share the owner or application identity.
 */
export async function provisionDbaObserverRole(databasePool, { username, password, appUsername = "" }) {
  assertRuntimeCredentials(username, password);
  if (username === appUsername) {
    throw new Error("DBA observer role must be distinct from the application runtime role.");
  }
  const client = await databasePool.connect();
  let inTransaction = false;
  try {
    await client.query("BEGIN");
    inTransaction = true;
    const identity = await client.query("SELECT current_user AS owner, current_database() AS database_name");
    const owner = identity.rows[0]?.owner;
    const databaseName = identity.rows[0]?.database_name;
    if (!owner || !databaseName || username === owner || username === "postgres") {
      throw new Error("DBA observer login must be distinct from the database owner.");
    }
    const group = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'wlms_dba_observer_ro'");
    if (!group.rowCount) throw new Error("Read-only DBA observer group is missing; apply the DBA observer migration first.");
    const existing = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [username]);
    const roleSql = existing.rowCount
      ? "SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', $1::text, $2::text) AS statement"
      : "SELECT format('CREATE ROLE %I WITH LOGIN PASSWORD %L INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', $1::text, $2::text) AS statement";
    await executeFormatted(client, roleSql, [username, password]);
    await executeFormatted(client,
      "SELECT format('GRANT CONNECT ON DATABASE %I TO %I', $1::text, $2::text) AS statement",
      [databaseName, username]);
    await executeFormatted(client,
      "SELECT format('GRANT %I TO %I', $1::text, $2::text) AS statement",
      ["wlms_dba_observer_ro", username]);
    await client.query("COMMIT");
    inTransaction = false;
    return { username, group: "wlms_dba_observer_ro", databaseName, created: existing.rowCount === 0 };
  } catch (error) {
    if (inTransaction) {
      try { await client.query("ROLLBACK"); } catch {}
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function provisionDbaControlRole(databasePool, { username, password, appUsername = "", observerUsername = "" }) {
  assertRuntimeCredentials(username, password);
  if (username === appUsername || username === observerUsername) throw new Error("DBA control login must be distinct from application and observer roles.");
  const client = await databasePool.connect(); let tx = false;
  try {
    await client.query("BEGIN"); tx = true;
    const identity = await client.query("SELECT current_user AS owner, current_database() AS database_name");
    const owner = identity.rows[0]?.owner, databaseName = identity.rows[0]?.database_name;
    if (!owner || !databaseName || username === owner || username === "postgres") throw new Error("DBA control login must be distinct from the database owner.");
    const group = await client.query("SELECT 1 FROM pg_roles WHERE rolname='wlms_dba_control_rw'");
    if (!group.rowCount) throw new Error("DBA control privilege group is missing; apply migration 0003 first.");
    const existing = await client.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [username]);
    const roleSql = existing.rowCount
      ? "SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', $1::text, $2::text) AS statement"
      : "SELECT format('CREATE ROLE %I WITH LOGIN PASSWORD %L INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', $1::text, $2::text) AS statement";
    await executeFormatted(client, roleSql, [username, password]);
    await executeFormatted(client, "SELECT format('GRANT CONNECT ON DATABASE %I TO %I', $1::text, $2::text) AS statement", [databaseName, username]);
    await executeFormatted(client, "SELECT format('GRANT %I TO %I', $1::text, $2::text) AS statement", ["wlms_dba_control_rw", username]);
    await client.query("COMMIT"); tx = false;
    return { username, group: "wlms_dba_control_rw", databaseName, created: existing.rowCount === 0 };
  } catch (error) { if (tx) { try { await client.query("ROLLBACK"); } catch {} } throw error; }
  finally { client.release(); }
}

export async function addAudit(actorId, action, entity = null, recordId = null, metadata = {}) {
  try {
    await pool.query(
      "INSERT INTO audit_events (actor_id, action, entity, record_id, metadata) VALUES ($1, $2, $3, $4, $5::jsonb)",
      [actorId || null, action, entity, recordId || null, JSON.stringify(metadata)]
    );
  } catch (error) {
    console.error("Audit event insert failed", error.message);
  }
}
