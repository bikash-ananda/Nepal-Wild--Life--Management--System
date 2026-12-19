import { pool } from "./db.js";
import { pruneCameraSnapshots } from "./media.js";

const apply = process.argv.includes("--apply");
const limitArg = process.argv.find((value) => value.startsWith("--limit="));
const retentionDays = process.env.CAMERA_SNAPSHOT_RETENTION_DAYS || 30;
const limit = limitArg ? Number(limitArg.slice("--limit=".length)) : 100;

try {
  const count = await pruneCameraSnapshots(pool, retentionDays, { apply, limit });
  if (apply) {
    console.log(`Deleted ${count} expired camera event record(s). Media files and metadata were retained.`);
  } else {
    console.log(`Dry run: ${count} expired camera event record(s) are candidates. No records or media were changed. Use --apply to prune this bounded batch.`);
  }
} catch (error) {
  console.error("Camera event cleanup failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
