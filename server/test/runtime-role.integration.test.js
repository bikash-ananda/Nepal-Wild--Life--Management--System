import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { provisionAppRuntimeRole } from "../src/db.js";

const connectionString = process.env.WLMS_TEST_DATABASE_URL;
const integrationTest = connectionString ? test : test.skip;

integrationTest("PostgreSQL enforces the API runtime role boundary", async () => {
  const ownerPool = new pg.Pool({ connectionString, max: 2 });
  const roleName = "wlms_app_test";
  const password = "test-runtime-password-with-at-least-32-chars";
  let runtimePool;

  try {
    await ownerPool.query(`
      CREATE TABLE app_records (entity text, id text, data jsonb);
      CREATE TABLE audit_events (id bigint);
      CREATE TABLE dba_agent_runs (id bigint);
      CREATE TABLE dba_agent_findings (id bigint);
      CREATE TABLE dba_agent_approvals (id bigint);
      CREATE TABLE dba_agent_audit (id bigint);
      CREATE TABLE wlms_schema_migrations (version bigint);
      CREATE SEQUENCE app_records_id_seq;
    `);

    await provisionAppRuntimeRole(ownerPool, { username: roleName, password });

    const role = await ownerPool.query(
      "SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = $1",
      [roleName]
    );
    assert.deepEqual(role.rows[0], {
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
      rolinherit: false,
    });

    const privileges = await ownerPool.query(`
      SELECT
        has_schema_privilege($1, 'public', 'USAGE') AS schema_usage,
        has_schema_privilege($1, 'public', 'CREATE') AS schema_create,
        has_table_privilege($1, 'app_records', 'SELECT') AS app_select,
        has_table_privilege($1, 'app_records', 'INSERT') AS app_insert,
        has_table_privilege($1, 'app_records', 'UPDATE') AS app_update,
        has_table_privilege($1, 'app_records', 'DELETE') AS app_delete,
        has_table_privilege($1, 'app_records', 'TRUNCATE') AS app_truncate,
        has_table_privilege($1, 'audit_events', 'UPDATE') AS audit_update,
        has_table_privilege($1, 'audit_events', 'DELETE') AS audit_delete,
        has_table_privilege($1, 'dba_agent_runs', 'SELECT') AS dba_select,
        has_table_privilege($1, 'wlms_schema_migrations', 'SELECT') AS migrations_select,
        has_sequence_privilege($1, 'app_records_id_seq', 'USAGE') AS sequence_usage
    `, [roleName]);
    assert.deepEqual(privileges.rows[0], {
      schema_usage: true,
      schema_create: false,
      app_select: true,
      app_insert: true,
      app_update: true,
      app_delete: true,
      app_truncate: false,
      audit_update: false,
      audit_delete: false,
      dba_select: false,
      migrations_select: false,
      sequence_usage: true,
    });

    await ownerPool.query("CREATE TABLE future_runtime_table (id bigint)");
    const future = await ownerPool.query(
      "SELECT has_table_privilege($1, 'future_runtime_table', 'SELECT') AS can_select, has_table_privilege($1, 'future_runtime_table', 'INSERT') AS can_insert",
      [roleName]
    );
    assert.deepEqual(future.rows[0], { can_select: true, can_insert: true });

    const testUrl = new URL(connectionString);
    runtimePool = new pg.Pool({
      host: testUrl.hostname,
      port: Number(testUrl.port || 5432),
      database: testUrl.pathname.slice(1),
      user: roleName,
      password,
      max: 1,
    });
    const connectedAs = await runtimePool.query("SELECT current_user AS username");
    assert.equal(connectedAs.rows[0].username, roleName);
    await runtimePool.query("INSERT INTO app_records (entity, id, data) VALUES ('test', '1', '{}'::jsonb)");
    await assert.rejects(() => runtimePool.query("CREATE TABLE forbidden_table (id integer)"));
    await assert.rejects(() => runtimePool.query("SELECT * FROM dba_agent_runs"));
    await assert.rejects(() => runtimePool.query("UPDATE audit_events SET id = 1"));
  } finally {
    if (runtimePool) await runtimePool.end();
    await ownerPool.query("DROP TABLE IF EXISTS future_runtime_table, app_records, audit_events, dba_agent_runs, dba_agent_findings, dba_agent_approvals, dba_agent_audit, wlms_schema_migrations CASCADE");
    await ownerPool.query("DROP SEQUENCE IF EXISTS app_records_id_seq CASCADE");
    const roleExists = await ownerPool.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [roleName]);
    if (roleExists.rowCount) {
      await ownerPool.query("DROP OWNED BY wlms_app_test");
      await ownerPool.query("DROP ROLE IF EXISTS wlms_app_test");
    }
    await ownerPool.end();
  }
});
