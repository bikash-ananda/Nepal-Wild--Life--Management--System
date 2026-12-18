import { pool } from "./db.js";
import { pruneCameraSnapshots } from "./media.js";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply") || process.env.CAMERA_CLEANUP_APPLY === "true";
const dryRun = args.has("--dry-run") || !apply;
const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.slice("--limit=".length)) : 500;

try {
  const report = await pruneCameraSnapshots(
    pool,
    process.env.CAMERA_SNAPSHOT_RETENTION_DAYS || 30,
    { dryRun, limit }
  );
  console.log(JSON.stringify(report, null, 2));
  if (dryRun) {
    console.log("Dry-run only. Pass --apply (or set CAMERA_CLEANUP_APPLY=true) to perform approved cleanup.");
  }
} catch (error) {
  console.error("Camera event cleanup failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
