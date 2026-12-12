import { pool, migrate, provisionAppRuntimeRole, provisionDbaObserverRole, provisionDbaControlRole } from "./db.js";

async function main() {
  const username = process.env.WLMS_APP_USER;
  const password = process.env.WLMS_APP_PASSWORD;
  if (!username || !password) {
    throw new Error("WLMS_APP_USER and WLMS_APP_PASSWORD are required by the migrator.");
  }
  try {
    await migrate();
    const role = await provisionAppRuntimeRole(pool, { username, password });
    let observerRole = null;
    if (process.env.WLMS_DBA_OBSERVER_USER || process.env.WLMS_DBA_OBSERVER_PASSWORD) {
      if (!process.env.WLMS_DBA_OBSERVER_USER || !process.env.WLMS_DBA_OBSERVER_PASSWORD) {
        throw new Error("Both WLMS_DBA_OBSERVER_USER and WLMS_DBA_OBSERVER_PASSWORD must be set together.");
      }
      observerRole = await provisionDbaObserverRole(pool, {
        username: process.env.WLMS_DBA_OBSERVER_USER,
        password: process.env.WLMS_DBA_OBSERVER_PASSWORD,
        appUsername: username,
      });
    }
    let controlRole = null;
    if (process.env.WLMS_DBA_CONTROL_USER || process.env.WLMS_DBA_CONTROL_PASSWORD) {
      if (!process.env.WLMS_DBA_CONTROL_USER || !process.env.WLMS_DBA_CONTROL_PASSWORD) {
        throw new Error("Both WLMS_DBA_CONTROL_USER and WLMS_DBA_CONTROL_PASSWORD must be set together.");
      }
      controlRole = await provisionDbaControlRole(pool, {
        username: process.env.WLMS_DBA_CONTROL_USER,
        password: process.env.WLMS_DBA_CONTROL_PASSWORD,
        appUsername: username,
        observerUsername: process.env.WLMS_DBA_OBSERVER_USER || "",
      });
    }
    process.stdout.write(JSON.stringify({
      status: "ready",
      runtime_role: role.username,
      database: role.databaseName,
      role_created: role.created,
      observer_role: observerRole?.username || null,
      observer_role_created: observerRole?.created ?? null,\n      control_role: controlRole?.username || null,\n      control_role_created: controlRole?.created ?? null,
    }) + "\\n");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  process.stderr.write(`WLMS migration failed: ${error.message}\n`);
  process.exitCode = 1;
});
