import test from "node:test";
import assert from "node:assert/strict";
import { inspectDataLifecycle } from "../src/dba-data-lifecycle.js";

function mockPool() {
  const calls = [];
  const results = [
    { rows: [{ asset_count: "12", total_bytes: "4096", older_than_policy_count: "2", older_than_policy_bytes: "1024", private_count: "10" }] },
    { rows: [{ orphan_count: "1", orphan_bytes: "256" }] },
    { rows: [{ total_count: "30", older_than_policy_count: "5" }] },
    { rows: [{ total_count: "8", older_than_policy_count: "3" }] },
  ];
  const client = {
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      if (String(sql).trimStart().startsWith("SELECT")) return results.shift();
      return { rows: [] };
    },
    release() { calls.push({ released: true }); },
  };
  return { calls, pool: { async connect() { return client; } } };
}

test("lifecycle inspection is read-only, bounded, and does not persist reports", async () => {
  const { pool, calls } = mockPool();
  const report = await inspectDataLifecycle(pool, { now: () => new Date("2026-12-13T00:00:00Z") });
  assert.equal(report.engine, "data_lifecycle");
  assert.equal(report.mode, "read_only_on_demand");
  assert.equal(report.persistedReport, false);
  assert.equal(report.storage.media.totalBytes, 4096);
  assert.equal(report.storage.unreferencedMediaCandidates.assets, 1);
  assert.equal(report.records.auditEvents.olderThanPolicy, 5);
  assert.equal(report.records.cameraEvents.olderThanPolicy, 3);
  assert.ok(calls.some(call => call.sql === "SET TRANSACTION READ ONLY"));
  assert.ok(calls.some(call => call.sql.includes("statement_timeout")));
  assert.ok(calls.at(-1).released);
  assert.equal(calls.filter(call => call.sql?.startsWith("DELETE") || call.sql?.startsWith("INSERT") || call.sql?.startsWith("UPDATE")).length, 0);
});

test("retention windows are clamped to safe positive bounds", async () => {
  const { pool } = mockPool();
  const report = await inspectDataLifecycle(pool, { mediaRetentionDays: -10, auditRetentionDays: 99999, cameraEventRetentionDays: 0 });
  assert.deepEqual(report.policy, { mediaRetentionDays: 1, auditRetentionDays: 3650, cameraEventRetentionDays: 30 });
});

test("failed inspection rolls back and releases its connection", async () => {
  let released = false, rolledBack = false;
  const pool = { async connect() { return {
    async query(sql) { if (String(sql).trimStart().startsWith("SELECT")) throw new Error("query failed"); if (sql === "ROLLBACK") rolledBack = true; return { rows: [] }; },
    release() { released = true; },
  }; } };
  await assert.rejects(inspectDataLifecycle(pool), /query failed/);
  assert.equal(rolledBack, true);
  assert.equal(released, true);
});
