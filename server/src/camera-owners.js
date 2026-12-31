import { addAudit } from "./db.js";
import { createInvite, createUser } from "./auth.js";
import { getRecord } from "./records.js";

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function requireAdmin(request) {
  if (request.user.role !== "admin") throw httpError(403, "Administrator access required.");
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerCameraOwnerRoutes(app, pool, requireAuth, checkOrigin, { onAccessRemoved = async () => {} } = {}) {
  const limited = { preHandler: requireAuth, config: { rateLimit: { max: 30, timeWindow: "10 minutes" } } };

  async function findOwner(id) {
    const result = uuid.test(String(id))
      ? await pool.query("SELECT id,email,full_name,role,status FROM app_users WHERE id=$1 AND role='camera_owner'", [id])
      : { rowCount: 0 };
    if (!result.rowCount) throw httpError(404, "Camera owner not found.");
    return result.rows[0];
  }

  async function requireCamera(id) {
    const camera = await getRecord(pool, "Camera", String(id || ""));
    if (!camera) throw httpError(404, "Camera not found.");
    return camera;
  }

  async function assign(cameraId, userId, actorId) {
    await pool.query("INSERT INTO camera_owners (camera_id,user_id,created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [cameraId, userId, actorId]);
    await addAudit(actorId, "camera.owner.add", "Camera", cameraId, { user_id: String(userId) });
  }

  app.get("/api/admin/camera-owners", { preHandler: requireAuth }, async (request, reply) => {
    requireAdmin(request);
    reply.header("Cache-Control", "no-store");
    const result = await pool.query(
      `SELECT u.id,u.email,u.full_name,u.status,u.last_login_at,
         COALESCE(array_agg(o.camera_id) FILTER (WHERE o.camera_id IS NOT NULL), '{}') AS camera_ids
       FROM app_users u LEFT JOIN camera_owners o ON o.user_id=u.id
       WHERE u.role='camera_owner' GROUP BY u.id ORDER BY u.full_name,u.email`
    );
    return result.rows;
  });

  app.post("/api/admin/camera-owners", limited, async (request, reply) => {
    requireAdmin(request);
    if (!checkOrigin(request, reply)) return;
    const camera = await requireCamera(request.body?.camera_id);
    const fullName = String(request.body?.full_name || "").trim();
    const email = String(request.body?.email || "").trim().toLowerCase();
    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw httpError(400, "Enter the owner's name and a valid email address.");
    let owner;
    try {
      owner = await createUser(pool, { full_name: fullName, email, role: "camera_owner" }, request.user.id, "active", { invited: true });
    } catch (error) {
      if (error.code === "23505") throw httpError(409, "An account with this email already exists. Choose the existing owner, or use a different email.");
      throw error;
    }
    await assign(camera.id, owner.id, request.user.id);
    const invite = await createInvite(pool, owner.id, request.user.id);
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send({ owner, invite_path: invite });
  });

  app.post("/api/admin/camera-owners/:id/invite", limited, async (request, reply) => {
    requireAdmin(request);
    if (!checkOrigin(request, reply)) return;
    const owner = await findOwner(request.params.id);
    if (owner.status !== "active") throw httpError(409, "This account is disabled. Enable it on the Accounts page first.");
    reply.header("Cache-Control", "no-store");
    return { invite_path: await createInvite(pool, owner.id, request.user.id) };
  });

  app.put("/api/cameras/:id/owners/:userId", { preHandler: requireAuth }, async (request, reply) => {
    requireAdmin(request);
    if (!checkOrigin(request, reply)) return;
    const [camera, owner] = [await requireCamera(request.params.id), await findOwner(request.params.userId)];
    await assign(camera.id, owner.id, request.user.id);
    return { success: true };
  });

  app.delete("/api/cameras/:id/owners/:userId", { preHandler: requireAuth }, async (request, reply) => {
    requireAdmin(request);
    if (!checkOrigin(request, reply)) return;
    const owner = await findOwner(request.params.userId);
    const removed = await pool.query("DELETE FROM camera_owners WHERE camera_id=$1 AND user_id=$2", [request.params.id, owner.id]);
    if (removed.rowCount) {
      await addAudit(request.user.id, "camera.owner.remove", "Camera", request.params.id, { user_id: String(owner.id) });
      await onAccessRemoved(request.params.id);
    }
    return { success: true };
  });
}
