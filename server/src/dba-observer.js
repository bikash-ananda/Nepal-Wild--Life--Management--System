import pg from "pg";

const { Pool } = pg;
const MAX_ROWS_PER_SECTION = 20;
const MAX_RESULT_BYTES = 64 * 1024;
const QUERY_TIMEOUT_MS = 3000;

// Fixed diagnostic catalogue. Never accept SQL, identifiers, or query fragments from an LLM.
export const diagnosticQueries = Object.freeze({
  database: `
    SELECT current_database() AS database_name,
           current_setting('server_version') AS server_version,
           pg_postmaster_start_time() AS server_started_at,
           pg_database_size(current_database())::bigint AS database_bytes
  `,
  connections: `
    SELECT state, count(*)::integer AS connection_count
    FROM pg_stat_activity
    WHERE datname = current_database()
    GROUP BY state
    ORDER BY connection_count DESC
    LIMIT 10
  `,
  largestRelations: `
    SELECT schemaname, relname AS relation_name,
           pg_total_relation_size(relid)::bigint AS total_bytes,
           n_live_tup::bigint AS estimated_live_rows,
           n_dead_tup::bigint AS estimated_dead_rows
    FROM pg_stat_user_tables
    ORDER BY pg_total_relation_size(relid) DESC
    LIMIT 20
  `,
  maintenance: `
    SELECT schemaname, relname AS relation_name,
           n_dead_tup::bigint AS estimated_dead_rows,
           last_vacuum, last_autovacuum, last_analyze, last_autoanalyze
    FROM pg_stat_user_tables
    ORDER BY n_dead_tup DESC
    LIMIT 20
  `,
  lockWaits: `
    SELECT count(*)::integer AS waiting_sessions
    FROM pg_stat_activity
    WHERE datname = current_database()
      AND wait_event_type = 'Lock'
  `,
  coordinateQuality: `
    SELECT entity, coordinate_records, invalid_coordinate_records
    FROM public.dba_agent_coordinate_quality
    WHERE invalid_coordinate_records > 0
    ORDER BY invalid_coordinate_records DESC
    LIMIT 20
  `,
});

export function createObserverPool(env = process.env) {
  const {
    WLMS_DBA_OBSERVER_HOST,
    WLMS_DBA_OBSERVER_DATABASE,
    WLMS_DBA_OBSERVER_USER,
    WLMS_DBA_OBSERVER_PASSWORD,
  } = env;
  if (![WLMS_DBA_OBSERVER_HOST, WLMS_DBA_OBSERVER_DATABASE, WLMS_DBA_OBSERVER_USER, WLMS_DBA_OBSERVER_PASSWORD].every(Boolean)) {
    return null;
  }
  if (WLMS_DBA_OBSERVER_USER === (env.PGUSER || "wildlife")
      || WLMS_DBA_OBSERVER_USER === (env.WLMS_APP_USER || "")) {
    throw new Error("The DBA observer must use a dedicated database role, not an application or migrator role.");
  }
  return new Pool({
    host: WLMS_DBA_OBSERVER_HOST,
    port: Number(env.WLMS_DBA_OBSERVER_PORT || 5432),
    database: WLMS_DBA_OBSERVER_DATABASE,
    user: WLMS_DBA_OBSERVER_USER,
    password: WLMS_DBA_OBSERVER_PASSWORD,
    max: 2,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: QUERY_TIMEOUT_MS,
    application_name: "wlms-dba-observer",
  });
}

export async function runReadOnlyDiagnostics(observerPool, { now = () => new Date() } = {}) {
  if (!observerPool) throw new Error("DBA observer is not configured; provide a dedicated read-only database role.");
  const client = await observerPool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("SET TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '3s'");
    await client.query("SET LOCAL lock_timeout = '1s'");

    const sections = {};
    for (const [name, sql] of Object.entries(diagnosticQueries)) {
      const result = await client.query(sql);
      sections[name] = (result.rows || []).slice(0, MAX_ROWS_PER_SECTION);
    }

    const payload = { collectedAt: now().toISOString(), sections };
    if (Buffer.byteLength(JSON.stringify(payload), "utf8") > MAX_RESULT_BYTES) {
      throw new Error("DBA diagnostic result exceeded the 64 KiB safety limit.");
    }
    await client.query("COMMIT");
    transactionStarted = false;
    return payload;
  } catch (error) {
    if (transactionStarted) {
      try { await client.query("ROLLBACK"); } catch {}
    }
    throw error;
  } finally {
    client.release();
  }
}
