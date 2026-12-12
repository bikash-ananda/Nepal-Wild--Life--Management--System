import { pool, migrate, provisionAppRuntimeRole } from "./db.js";

async function main() {
  const username = process.env.WLMS_APP_USER;
  const password = process.env.WLMS_APP_PASSWORD;
  if (!username || !password) {
    throw new Error("WLMS_APP_USER and WLMS_APP_PASSWORD are required by the migrator.");
  }
  try {
    await migrate();
    const role = await provisionAppRuntimeRole(pool, { username, password });
    process.stdout.write(JSON.stringify({
      status: "ready",
      runtime_role: role.username,
      database: role.databaseName,
      role_created: role.created,
    }) + "\n");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  process.stderr.write(`WLMS migration failed: ${error.message}\n`);
  process.exitCode = 1;
});
