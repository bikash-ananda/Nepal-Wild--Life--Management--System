import { migrate, pool } from "./db.js";

try {
  await migrate();
  console.log("WLMS database migration completed.");
} catch (error) {
  console.error("WLMS database migration failed.", {
    code: error?.code || "unknown",
    message: String(error?.message || "Unknown migration error").slice(0, 500),
  });
  process.exitCode = 1;
} finally {
  await pool.end();
}
