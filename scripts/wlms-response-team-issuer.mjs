#!/usr/bin/env node
import { generateKeyPairSync, createPrivateKey, createHash, sign } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

function usage() {
  process.stderr.write(
    "Usage:\n" +
    "  node scripts/wlms-response-team-issuer.mjs generate <private-key.pem>\n" +
    "  node scripts/wlms-response-team-issuer.mjs sign <private-key.pem> <teamId> <keyVersion> <hpkeFingerprint> <signingFingerprint> <issuedAtISO> <expiresAtISO>\n" +
    "  node scripts/wlms-response-team-issuer.mjs sign-snapshot <private-key.pem> <teamId> <snapshotVersion> <issuedAtISO> <expiresAtISO> <entries.json>\n"
  );
  process.exit(2);
}

const [mode, ...args] = process.argv.slice(2);
if (mode === "generate") {
  const [privatePath] = args;
  if (!privatePath) usage();
  const pair = generateKeyPairSync("ed25519");
  await writeFile(privatePath, pair.privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 });
  const publicDer = pair.publicKey.export({ type: "spki", format: "der" });
  process.stdout.write(JSON.stringify({
    publicKeySpki: publicDer.toString("base64"),
    fingerprint: createHash("sha256").update(publicDer).digest("hex"),
    privateKeyPath: privatePath,
    warning: "Keep the private key offline and backed up securely. Never upload it to WLMS or commit it."
  }, null, 2) + "\n");
} else if (mode === "sign") {
  const [privatePath, teamId, versionText, hpkeFingerprint, signingFingerprint, issuedAtText, expiresAtText] = args;
  if (!expiresAtText || !/^[A-Za-z0-9:_-]{1,128}$/.test(teamId) ||
      !/^\d+$/.test(versionText) ||
      !/^[a-f0-9]{64}$/.test(hpkeFingerprint) ||
      !/^[a-f0-9]{64}$/.test(signingFingerprint)) usage();
  const issuedAt = new Date(issuedAtText);
  const expiresAt = new Date(expiresAtText);
  if (!Number.isFinite(issuedAt.getTime()) || !Number.isFinite(expiresAt.getTime()) ||
      issuedAt.toISOString() !== issuedAtText || expiresAt.toISOString() !== expiresAtText ||
      expiresAt <= issuedAt || expiresAt.getTime() - issuedAt.getTime() > 365 * 86400000) usage();
  const message = [
    "WLMS_RESPONSE_TEAM_KEY_BUNDLE_V1",
    teamId,
    String(Number(versionText)),
    hpkeFingerprint,
    signingFingerprint,
    issuedAtText,
    expiresAtText,
  ].join("\n");
  const privateKey = createPrivateKey(await readFile(privatePath));
  process.stdout.write(JSON.stringify({
    protocol: "WLMS_RESPONSE_TEAM_KEY_BUNDLE_V1",
    message,
    issuerSignature: sign(null, Buffer.from(message, "utf8"), privateKey).toString("base64"),
  }, null, 2) + "\n");
} else if (mode === "sign-snapshot") {
  const [privatePath, teamId, versionText, issuedAtText, expiresAtText, entriesPath] = args;
  if (!entriesPath || !/^[A-Za-z0-9:_-]{1,128}$/.test(teamId || "") || !/^\\d+$/.test(versionText || "")) usage();
  const issuedAt = new Date(issuedAtText);
  const expiresAt = new Date(expiresAtText);
  if (!Number.isFinite(issuedAt.getTime()) || !Number.isFinite(expiresAt.getTime()) ||
      issuedAt.toISOString() !== issuedAtText || expiresAt.toISOString() !== expiresAtText ||
      expiresAt <= issuedAt || expiresAt.getTime() - issuedAt.getTime() > 24 * 60 * 60 * 1000) usage();
  const entries = JSON.parse(await readFile(entriesPath, "utf8"));
  if (!Array.isArray(entries) || entries.length > 1000) usage();
  const canonical = entries.map((entry) => ({
    keyId: String(entry.keyId), keyVersion: Number(entry.keyVersion),
    hpkeFingerprint: String(entry.hpkeFingerprint), signingFingerprint: String(entry.signingFingerprint),
    status: String(entry.status), revokedAt: entry.revokedAt === null ? null : String(entry.revokedAt),
    expiresAt: String(entry.expiresAt),
  })).sort((a, b) => a.keyVersion - b.keyVersion || a.keyId.localeCompare(b.keyId));
  const message = [
    "WLMS_RESPONSE_TEAM_REVOCATION_SNAPSHOT_V1", teamId, String(Number(versionText)),
    issuedAtText, expiresAtText, JSON.stringify(canonical),
  ].join("\\n");
  const privateKey = createPrivateKey(await readFile(privatePath));
  process.stdout.write(JSON.stringify({
    protocol: "WLMS_RESPONSE_TEAM_REVOCATION_SNAPSHOT_V1",
    teamId, snapshotVersion: Number(versionText), issuedAt: issuedAtText, expiresAt: expiresAtText,
    entries: canonical,
    issuerSignature: sign(null, Buffer.from(message, "utf8"), privateKey).toString("base64"),
  }, null, 2) + "\\n");
} else {
  usage();
}
