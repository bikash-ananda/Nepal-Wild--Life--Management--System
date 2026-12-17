import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  verifyDeploymentEntitlement,
  loadDeploymentAuthorization,
  isGraceAllowedRequest,
  deploymentAuthorizationGuard,
} from "../src/deployment-authorization.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
function issue(overrides = {}, now = 1_800_000_000) {
  const payload = {
    iss: "wlms-owner", aud: "wlms-official-api", product: "WLMS",
    license_id: "license-test", deployment_id: "deployment-test",
    iat: now - 60, exp: now + 3600, grace_until: now + 7200,
    capabilities: ["api:official", "reports:submit"],
    ...overrides,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return encoded + "." + sign(null, Buffer.from(encoded, "ascii"), privateKey).toString("base64url");
}

test("valid owner-signed deployment entitlement is active", () => {
  const result = verifyDeploymentEntitlement({ token: issue(), publicKeyPem, now: 1_800_000_000_000 });
  assert.equal(result.status, "active");
  assert.equal(result.claims.deployment_id, "deployment-test");
});

test("tampered entitlement is rejected", () => {
  const token = issue();
  const [payload, signature] = token.split(".");
  const changed = Buffer.from(JSON.stringify({ iss: "attacker" })).toString("base64url");
  const result = verifyDeploymentEntitlement({ token: changed + "." + signature, publicKeyPem, now: 1_800_000_000_000 });
  assert.equal(result.status, "invalid");
  assert.equal(result.reason, "signature_invalid");
});

test("expired entitlement enters bounded grace and then expires", () => {
  const token = issue({}, 1_800_000_000);
  assert.equal(verifyDeploymentEntitlement({ token, publicKeyPem, now: (1_800_000_000 + 4000) * 1000 }).status, "grace");
  assert.equal(verifyDeploymentEntitlement({ token, publicKeyPem, now: (1_800_000_000 + 8000) * 1000 }).status, "expired");
});

test("wrong product/audience and excessive grace are rejected", () => {
  assert.equal(verifyDeploymentEntitlement({ token: issue({ aud: "other" }), publicKeyPem, now: 1_800_000_000_000 }).status, "invalid");
  assert.equal(verifyDeploymentEntitlement({ token: issue({ grace_until: 1_800_000_000 + 8 * 86400 }), publicKeyPem, now: 1_800_000_000_000 }).status, "invalid");
});

test("enforcement is opt-in until a signed license is configured", () => {
  assert.equal(loadDeploymentAuthorization({ WLMS_LICENSE_ENFORCEMENT: "false" }).status, "not_enforced");
  assert.equal(loadDeploymentAuthorization({ WLMS_LICENSE_ENFORCEMENT: "true" }).status, "missing");
});

test("grace mode allows only emergency photo submission and report retrieval", () => {
  assert.equal(isGraceAllowedRequest({ method: "POST", url: "/api/public/uploads" }), true);
  assert.equal(isGraceAllowedRequest({ method: "POST", url: "/api/functions/publicCapture" }), true);
  assert.equal(isGraceAllowedRequest({ method: "GET", url: "/api/public/photo-reports/capture_123" }), true);
  assert.equal(isGraceAllowedRequest({ method: "POST", url: "/api/admin/users" }), false);
});

test("grace mode enforces separate submit and read capabilities", async () => {
  const makeReply = () => ({
    statusCode: null,
    payload: null,
    code(status) { this.statusCode = status; return this; },
    send(payload) { this.payload = payload; return payload; },
  });
  const submitOnly = { enforcement: true, status: "grace", claims: { capabilities: ["reports:submit"] } };
  const submitReply = makeReply();
  await deploymentAuthorizationGuard(() => submitOnly)({ method: "POST", url: "/api/public/uploads" }, submitReply);
  assert.equal(submitReply.statusCode, null);
  const readReply = makeReply();
  await deploymentAuthorizationGuard(() => submitOnly)({ method: "GET", url: "/api/public/photo-reports/capture_123" }, readReply);
  assert.equal(readReply.statusCode, 503);
  const readOnly = { enforcement: true, status: "grace", claims: { capabilities: ["reports:read"] } };
  const readOnlyReply = makeReply();
  await deploymentAuthorizationGuard(() => readOnly)({ method: "POST", url: "/api/public/uploads" }, readOnlyReply);
  assert.equal(readOnlyReply.statusCode, 503);
});

test("revoked owner license or deployment is denied", () => {
  const token = issue();
  const payload = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
  const publicKeyBase64 = Buffer.from(publicKeyPem).toString("base64");
  const revoked = loadDeploymentAuthorization({
    WLMS_LICENSE_ENFORCEMENT: "true",
    WLMS_DEPLOYMENT_LICENSE: token,
    WLMS_LICENSE_PUBLIC_KEY: publicKeyBase64,
    WLMS_REVOKED_LICENSE_IDS: payload.license_id,
  }, 1_800_000_000_000);
  assert.equal(revoked.status, "revoked");
});
