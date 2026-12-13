#!/usr/bin/env node
import { generateKeyPairSync, createPrivateKey, createHash, sign } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

function usage() {
  process.stderr.write(
    "Usage:\n" +
    "  node scripts/wlms-response-team-issuer.mjs generate <private-key.pem>\n" +
    "  node scripts/wlms-response-team-issuer.mjs sign <private-key.pem> <teamId> <keyVersion> <hpkeFingerprint> <signingFingerprint> <issuedAtISO> <expiresAtISO>\n"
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
} else {
  usage();
}
