import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { provisionAppRuntimeRole } from "../src/db.js";
import { runVersionedMigrations } from "../src/migrations.js";

const connectionString = process.env.WLMS_TEST_DATABASE_URL;
const integrationTest = connectionString ? test : test.skip;

integrationTest("PostgreSQL enforces isolated API and aggregate-only observer roles", async () => {
  const ownerPool = new pg.Pool({ connectionString, max: 2 });
  const appRole = "wlms_app_test";
  const observerRole = "wlms_observer_test";
  const appPassword = "test-runtime-password-with-at-least-32-chars";
  const observerPassword = "test-observer-password-with-at-least-32-chars";
  let appPool;
  let observerPool;

  try {
    await ownerPool.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
    await ownerPool.query(`
      CREATE TABLE app_users (id uuid PRIMARY KEY);
      CREATE TABLE app_records (
        entity text NOT NULL,
        id text NOT NULL,
        data jsonb NOT NULL DEFAULT '{}'::jsonb,
        PRIMARY KEY (entity, id)
      );
      CREATE TABLE audit_events (id bigint);
      INSERT INTO app_records (entity, id, data) VALUES
        ('Camera', 'camera-secret-1', '{"latitude":"27.7","longitude":"85.3","camera_password":"must-not-leak"}'),
        ('Observation', 'bad-coordinate-1', '{"latitude":"999","longitude":"85.3"}'),
        ('Observation', 'missing-coordinate-1', '{"latitude":"27.7"}');
    `);

    await runVersionedMigrations(ownerPool);
    await provisionAppRuntimeRole(ownerPool, { username: appRole, password: appPassword });

    await ownerPool.query(
      "CREATE ROLE wlms_observer_test LOGIN PASSWORD $1 INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS",
      [observerPassword]
    ).catch(async () => {
      // PostgreSQL does not accept bind parameters in CREATE ROLE utility statements.
      await ownerPool.query("CREATE ROLE wlms_observer_test LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
      await ownerPool.query("ALTER ROLE wlms_observer_test PASSWORD $1", [observerPassword]);
    });
    await ownerPool.query("GRANT wlms_dba_observer_ro TO wlms_observer_test");

    const role = await ownerPool.query(
      "SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = $1",
      [appRole]
    );
    assert.deepEqual(role.rows[0], {
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
      rolinherit: false,
    });

    const observerPrivileges = await ownerPool.query(`
      SELECT
        has_table_privilege($1, 'public.dba_agent_coordinate_quality', 'SELECT') AS view_select,
        has_table_privilege($1, 'public.app_records', 'SELECT') AS raw_select,
        has_table_privilege($1, 'public.dba_agent_coordinate_quality', 'INSERT') AS view_insert,
        has_schema_privilege($1, 'public', 'CREATE') AS schema_create
    `, [observerRole]);
    assert.deepEqual(observerPrivileges.rows[0], {
      view_select: true,
      raw_select: false,
      view_insert: false,
      schema_create: false,
    });

    const testUrl = new URL(connectionString);
    const connection = {
      host: testUrl.hostname,
      port: Number(testUrl.port || 5432),
      database: testUrl.pathname.slice(1),
      max: 1,
    };
    appPool = new pg.Pool({ ...connection, user: appRole, password: appPassword });
    observerPool = new pg.Pool({ ...connection, user: observerRole, password: observerPassword });

    assert.equal((await appPool.query("SELECT current_user AS username")).rows[0].username, appRole);
    await appPool.query("INSERT INTO app_records (entity, id, data) VALUES ('test', '1', '{}'::jsonb)");
    await assert.rejects(() => appPool.query("CREATE TABLE forbidden_table (id integer)"));
    await assert.rejects(() => appPool.query("SELECT * FROM dba_agent_runs"));
    await assert.rejects(() => appPool.query("UPDATE audit_events SET id = 1"));

    assert.equal((await observerPool.query("SELECT current_user AS username")).rows[0].username, observerRole);
    const aggregates = await observerPool.query(
      "SELECT entity, coordinate_records, invalid_coordinate_records FROM public.dba_agent_coordinate_quality ORDER BY entity"
    );
    assert.deepEqual(aggregates.rows, [
      { entity: "Observation", coordinate_records: "2", invalid_coordinate_records: "2" },
    ]);
    await assert.rejects(() => observerPool.query("SELECT * FROM public.app_records"));
    await assert.rejects(() => observerPool.query("INSERT INTO public.app_records (entity, id) VALUES ('x', 'y')"));
    await assert.rejects(() => observerPool.query("UPDATE public.dba_agent_coordinate_quality SET entity = 'x'"));
  } finally {
    if (appPool) await appPool.end();
    if (observerPool) await observerPool.end();
    await ownerPool.query("DROP VIEW IF EXISTS public.dba_agent_coordinate_quality CASCADE");
    await ownerPool.query("DROP TABLE IF EXISTS public.dba_agent_runs, public.dba_agent_findings, public.dba_agent_approvals, public.dba_agent_audit, public.wlms_schema_migrations, public.app_records, public.app_users, public.audit_events CASCADE");
    for (const roleName of [observerRole, appRole, "wlms_dba_observer_ro"]) {
      const roleExists = await ownerPool.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [roleName]);
      if (roleExists.rowCount) {
        await ownerPool.query("DROP OWNED BY " + roleName);
        await ownerPool.query("DROP ROLE IF EXISTS " + roleName);
      }
    }
    await ownerPool.end();
  }
});
