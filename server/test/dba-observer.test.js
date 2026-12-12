import test from "node:test";
import assert from "node:assert/strict";
import { createObserverPool, diagnosticQueries, runReadOnlyDiagnostics } from "../src/dba-observer.js";

test("observer is disabled unless all dedicated credentials are configured", () => {
  assert.equal(createObserverPool({}), null);
});

test("observer refuses to reuse the API or migrator database identity", () => {
  const base = {
    WLMS_DBA_OBSERVER_HOST: "db",
    WLMS_DBA_OBSERVER_DATABASE: "wlms",
    WLMS_DBA_OBSERVER_PASSWORD: "secret",
  };
  assert.throws(() => createObserverPool({ ...base, WLMS_DBA_OBSERVER_USER: "api", PGUSER: "api" }), /dedicated database role/);
  assert.throws(() => createObserverPool({ ...base, WLMS_DBA_OBSERVER_USER: "migrator", WLMS_APP_USER: "migrator" }), /dedicated database role/);
});

test("coordinate diagnostics read only the aggregate view, never raw wildlife records", () => {
  const sql = diagnosticQueries.coordinateQuality;
  assert.match(sql, /FROM public\.dba_agent_coordinate_quality/i);
  assert.doesNotMatch(sql, /FROM\s+app_records/i);
  assert.match(sql, /invalid_coordinate_records > 0/i);
});

test("diagnostics use a fixed read-only catalogue with bounded sections", async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql.trim());
      if (sql === "BEGIN" || sql === "SET TRANSACTION READ ONLY" || sql.startsWith("SET LOCAL") || sql === "COMMIT") return { rows: [] };
      return { rows: Array.from({ length: 30 }, (_, i) => ({ index: i })) };
    },
    release() {},
  };
  const result = await runReadOnlyDiagnostics({ async connect() { return client; } }, {
    now: () => new Date("2026-12-12T00:00:00.000Z"),
  });
  assert.equal(result.collectedAt, "2026-12-12T00:00:00.000Z");
  assert.deepEqual(Object.keys(result.sections), Object.keys(diagnosticQueries));
  assert.equal(result.sections.largestRelations.length, 20);
  assert.ok(statements.includes("SET TRANSACTION READ ONLY"));
  assert.ok(statements.includes("COMMIT"));
  assert.ok(Object.values(diagnosticQueries).every(sql => /^\s*SELECT\b/i.test(sql)));
});

test("diagnostics roll back and release the connection after a query error", async () => {
  const statements = [];
  let released = false;
  const client = {
    async query(sql) {
      statements.push(sql.trim());
      if (sql === diagnosticQueries.database) throw new Error("permission denied");
      return { rows: [] };
    },
    release() { released = true; },
  };
  await assert.rejects(() => runReadOnlyDiagnostics({ async connect() { return client; } }), /permission denied/);
  assert.ok(statements.includes("ROLLBACK"));
  assert.equal(released, true);
});
