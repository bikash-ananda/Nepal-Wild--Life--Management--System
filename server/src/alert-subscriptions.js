import { addAudit } from "./db.js";
export function normalizePhone(value) {
  return String(value || "").replace(/[\s()-]/g, "").slice(0, 24);
}

export function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
}

export function validateCoordinates(latitudeValue, longitudeValue) {
  if (latitudeValue == null || longitudeValue == null ||
      String(latitudeValue).trim() === "" || String(longitudeValue).trim() === "") {
    throw Object.assign(new Error("A valid farm latitude and longitude are required for location-based alerts."), { statusCode: 400 });
  }
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw Object.assign(new Error("A valid farm latitude and longitude are required for location-based alerts."), { statusCode: 400 });
  }
  return { latitude, longitude };
}

function requireAdmin(request, reply) {
  if (request.user?.role !== "admin") {
    reply.code(403).send({ error: "Administrator access is required." });
    return false;
  }
  return true;
}

export function registerAlertSubscriptionRoutes(app, pool, requireAuth, checkOrigin) {
  app.post("/api/public/alert-subscriptions", {
    config: { rateLimit: { max: 5, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    return reply.code(410).send({
      error: "Farmer alert registration is paused until WLMS can safely use the registered permanent address linked to the farmer account. No new GPS or contact details are collected.",
    });
  });


  app.post("/api/admin/alert-subscriptions/preview-match", { preHandler: requireAuth }, async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    if (!checkOrigin(request, reply)) return;
    return reply.code(503).send({
      error: "Address-based matching is unavailable until the canonical registered address fields and farmer account link are verified. No alert recipients were selected.",
    });
  });


  app.get("/api/admin/alert-subscriptions", { preHandler: requireAuth }, async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const requestedLimit = Number.parseInt(request.query?.limit || "50", 10);
    const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 50;
    const result = await pool.query(
      `SELECT id, name, phone, email, province, district, municipality, ward,
              farm_latitude, farm_longitude, location_accuracy_m, location_source,
              channel_consents, risk_preferences, preferred_language, status,
              created_at, updated_at
       FROM alert_subscriptions ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    return { subscriptions: result.rows };
  });
}
