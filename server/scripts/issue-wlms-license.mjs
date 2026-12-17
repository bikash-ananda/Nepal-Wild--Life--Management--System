#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { sign } from "node:crypto";

function arg(name, fallback = "") {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 ? process.argv[index + 1] || fallback : fallback;
}

const privateKeyPath = arg("private-key");
const deploymentId = arg("deployment-id");
const licenseId = arg("license-id", "wlms-" + Date.now());
const days = Number(arg("days", "90"));
const graceHours = Number(arg("grace-hours", "24"));
if (!privateKeyPath || !deploymentId || !Number.isInteger(days) || days < 1 || days > 3650 ||
    !Number.isInteger(graceHours) || graceHours < 0 || graceHours > 168) {
  process.stderr.write("Usage: node server/scripts/issue-wlms-license.mjs --private-key <offline-key.pem> --deployment-id <id> [--license-id <id>] [--days 90] [--grace-hours 24]\n");
  process.exit(2);
}
const privateKey = await readFile(privateKeyPath, "utf8");
const now = Math.floor(Date.now() / 1000);
const payload = {
  iss: "wlms-owner",
  aud: "wlms-official-api",
  product: "WLMS",
  license_id: licenseId,
  deployment_id: deploymentId,
  iat: now,
  exp: now + days * 86400,
  grace_until: now + days * 86400 + graceHours * 3600,
  capabilities: ["api:official", "reports:submit", "reports:read", "ai:process", "updates:receive"],
};
const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
const signature = sign(null, Buffer.from(encoded, "ascii"), privateKey).toString("base64url");
process.stdout.write(encoded + "." + signature + "\n");
