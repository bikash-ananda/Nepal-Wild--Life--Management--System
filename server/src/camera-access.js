import { canReadSite } from "./records.js";

// A camera owner is a member of the public with one app. New endpoints stay closed to them unless listed here.
const ownerRoutes = new Set([
  "GET /api/auth/me",
  "POST /api/auth/logout",
  "GET /api/my-cameras",
  "GET /api/cameras/:id/stream",
  "GET /api/cameras/:id/snapshot",
  "POST /api/cameras/:id/view-token",
  "POST /api/cameras/:id/control/dolynk-ptz",
  "GET /api/cameras/:id/talk",
]);

export function roleMayCall(role, method, url) {
  return role !== "camera_owner" || ownerRoutes.has(`${method} ${url}`);
}

/** Owners need an explicit assignment; everyone else but administrators needs the camera's site. */
export async function canAccessCamera(pool, user, camera) {
  if (user.role === "admin") return true;
  if (user.role === "camera_owner") {
    const result = await pool.query("SELECT 1 FROM camera_owners WHERE camera_id=$1 AND user_id=$2", [String(camera.id), String(user.id)]);
    return result.rowCount > 0;
  }
  return Boolean(camera.site_id) && canReadSite(user, camera);
}
