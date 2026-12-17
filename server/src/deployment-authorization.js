import { createPublicKey, verify } from "node:crypto";

const OWNER_DIAGNOSTIC_ROUTES = new Set([
  "GET /api/health",
  "POST /api/auth/login",
  "GET /api/admin/security/deployment",
]);

const SAFE_GRACE_ROUTES = new Set([
  "POST /api/public/uploads",
  "POST /api/functions/publicCapture",
]);

function decodeSegment(value) {
  return Buffer.from(value, "base64url");
}

export function verifyDeploymentEntitlement({ token, publicKeyPem, now = Date.now() }) {
  if (!token || !publicKeyPem) return { status: "missing", claims: null, reason: "license_or_public_key_missing" };
  const parts = String(token).split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { status: "invalid", claims: null, reason: "malformed_entitlement" };
  let claims;
  try {
    const publicKey = createPublicKey(publicKeyPem);
    const signature = decodeSegment(parts[1]);
    const valid = verify(null, Buffer.from(parts[0], "ascii"), publicKey, signature);
    if (!valid) return { status: "invalid", claims: null, reason: "signature_invalid" };
    claims = JSON.parse(decodeSegment(parts[0]).toString("utf8"));
  } catch {
    return { status: "invalid", claims: null, reason: "signature_or_payload_invalid" };
  }
  const required = ["license_id", "deployment_id", "product", "aud", "iss", "iat", "exp", "grace_until"];
  if (!claims || typeof claims !== "object" || required.some((key) => claims[key] === undefined)) {
    return { status: "invalid", claims: null, reason: "required_claim_missing" };
  }
  if (claims.product !== "WLMS" || claims.aud !== "wlms-official-api" || claims.iss !== "wlms-owner") {
    return { status: "invalid", claims: null, reason: "wrong_entitlement_scope" };
  }
  if (typeof claims.license_id !== "string" || !claims.license_id.length || claims.license_id.length > 100 ||
      typeof claims.deployment_id !== "string" || !claims.deployment_id.length || claims.deployment_id.length > 100 ||
      !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) ||
      !Number.isInteger(claims.grace_until) || claims.exp <= claims.iat || claims.exp - claims.iat > 3650 * 86400 ||
      claims.grace_until < claims.exp || claims.grace_until > claims.exp + 7 * 86400 ||
      !Array.isArray(claims.capabilities) || claims.capabilities.length > 30 ||
      claims.capabilities.some((item) => typeof item !== "string" || item.length > 80)) {
    return { status: "invalid", claims: null, reason: "entitlement_claims_invalid" };
  }
  const nowSeconds = Math.floor(now / 1000);
  if (claims.iat > nowSeconds + 300) return { status: "invalid", claims: null, reason: "entitlement_from_future" };
  if (nowSeconds <= claims.exp) return { status: "active", claims, reason: null };
  if (nowSeconds <= claims.grace_until) return { status: "grace", claims, reason: "entitlement_in_offline_grace" };
  return { status: "expired", claims, reason: "entitlement_expired" };
}

export function loadDeploymentAuthorization(env = process.env, now = Date.now()) {
  const enforcement = String(env.WLMS_LICENSE_ENFORCEMENT || "false").toLowerCase() === "true";
  if (!enforcement) return { enforcement: false, status: "not_enforced", claims: null, reason: null };
  const publicKeyValue = String(env.WLMS_LICENSE_PUBLIC_KEY || "");
  const publicKeyPem = publicKeyValue.includes("-----BEGIN")
    ? publicKeyValue.replace(/\\n/g, "\n")
    : Buffer.from(publicKeyValue, "base64").toString("utf8");
  const verified = verifyDeploymentEntitlement({
    token: env.WLMS_DEPLOYMENT_LICENSE,
    publicKeyPem,
    now,
  });
  if (verified.claims) {
    const revokedLicenses = new Set(String(env.WLMS_REVOKED_LICENSE_IDS || "").split(",").map((value) => value.trim()).filter(Boolean));
    const revokedDeployments = new Set(String(env.WLMS_REVOKED_DEPLOYMENT_IDS || "").split(",").map((value) => value.trim()).filter(Boolean));
    if (revokedLicenses.has(verified.claims.license_id) || revokedDeployments.has(verified.claims.deployment_id)) {
      return { enforcement: true, status: "revoked", claims: verified.claims, reason: "owner_revoked_entitlement" };
    }
  }
  return { enforcement: true, ...verified };
}

export function isGraceAllowedRequest(request) {
  const method = String(request.method || "GET").toUpperCase();
  const path = String(request.url || "").split("?")[0];
  if (SAFE_GRACE_ROUTES.has(method + " " + path)) return true;
  if (method === "GET" && /^\/api\/public\/photo-reports\/[A-Za-z0-9_-]{1,180}$/.test(path)) return true;
  return false;
}

export function deploymentAuthorizationGuard(getAuthorization, onDenied = async () => {}) {
  return async function requireDeploymentAuthorization(request, reply) {
    const authorization = getAuthorization();
    if (!authorization.enforcement) return;
    const requestKey = String(request.method || "GET").toUpperCase() + " " + String(request.url || "").split("?")[0];
    if (OWNER_DIAGNOSTIC_ROUTES.has(requestKey)) return;
    if (authorization.status === "active" && authorization.claims?.capabilities?.includes("api:official")) return;
    const graceCapability = String(request.method || "GET").toUpperCase() === "GET" ? "reports:read" : "reports:submit";
    if (authorization.status === "grace" && isGraceAllowedRequest(request) &&
        authorization.claims?.capabilities?.includes(graceCapability)) return;
    await onDenied(authorization, request).catch(() => {});
    return reply.code(503).send({
      error: "This WLMS deployment is not currently authorized for this service operation.",
      code: "WLMS_DEPLOYMENT_NOT_AUTHORIZED",
      authorization_status: authorization.status,
    });
  };
}

export function safeAuthorizationSummary(authorization) {
  return {
    enforcement: Boolean(authorization.enforcement),
    status: authorization.status,
    license_id: authorization.claims?.license_id || null,
    deployment_id: authorization.claims?.deployment_id || null,
    expires_at: authorization.claims?.exp ? new Date(authorization.claims.exp * 1000).toISOString() : null,
    grace_until: authorization.claims?.grace_until ? new Date(authorization.claims.grace_until * 1000).toISOString() : null,
    capabilities: authorization.claims?.capabilities || [],
    reason: authorization.reason || null,
  };
}
