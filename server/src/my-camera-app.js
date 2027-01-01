import { addAudit } from "./db.js";

const defaultName = "My Camera";
const maxLength = 30;

async function savedName(pool) {
  const result = await pool.query("SELECT data->>'name' AS name FROM app_records WHERE entity='AppSettings' AND id='my-camera'");
  return result.rows[0]?.name || "";
}

/** The camera owner app's name. Public, because it shows before sign-in and when installing. */
export function registerMyCameraAppRoutes(app, pool, requireAuth, checkOrigin) {
  app.get("/api/my-camera-app", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return { name: await savedName(pool) };
  });

  app.get("/api/my-camera-app/manifest.json", async (_request, reply) => {
    const name = await savedName(pool) || defaultName;
    reply.header("Cache-Control", "no-cache").type("application/manifest+json");
    return JSON.stringify({
      id: "/my-camera", name, short_name: name,
      description: "Watch, listen to, speak through and move your own camera.",
      lang: "en", start_url: "/my-camera", scope: "/my-camera", display: "standalone",
      background_color: "#f8fafc", theme_color: "#022c22",
      icons: [
        { src: "/icons/my-camera-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/my-camera-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/my-camera-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    });
  });

  app.put("/api/admin/my-camera-app", { preHandler: requireAuth }, async (request, reply) => {
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator access required." });
    if (!checkOrigin(request, reply)) return;
    // An empty name goes back to the default.
    const name = String(request.body?.name ?? "").replace(/[\s\p{Cc}]+/gu, " ").trim();
    if ([...name].length > maxLength) return reply.code(400).send({ error: `Use ${maxLength} characters or fewer.` });
    await pool.query(
      `INSERT INTO app_records (entity,id,data,created_by,updated_by) VALUES ('AppSettings','my-camera',$1::jsonb,$2,$2)
       ON CONFLICT (entity,id) DO UPDATE SET data=EXCLUDED.data, updated_by=EXCLUDED.updated_by, updated_at=now()`,
      [JSON.stringify({ name }), request.user.id]
    );
    await addAudit(request.user.id, "my_camera_app.rename", "AppSettings", "my-camera", { name }).catch(() => {});
    return { name };
  });
}
