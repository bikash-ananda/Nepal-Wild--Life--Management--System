#!/usr/bin/env node
import { generateKeyPairSync } from "node:crypto";
import { chmod, writeFile } from "node:fs/promises";
import path from "node:path";

const directory = process.argv[2];
if (!directory) {
  process.stderr.write("Usage: node server/scripts/generate-wlms-license-keys.mjs <secure-directory>\n");
  process.exit(2);
}
const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const privatePath = path.join(directory, "wlms-license-private.pem");
const publicPath = path.join(directory, "wlms-license-public.pem");
await writeFile(privatePath, privateKey, { mode: 0o600, flag: "wx" });
await writeFile(publicPath, publicKey, { mode: 0o644, flag: "wx" });
await chmod(privatePath, 0o600);
process.stdout.write("Created offline Ed25519 signing key pair. Keep the private key offline and never upload it to GitHub, the app, or the deployment server.\n");
process.stdout.write("Public key path: " + publicPath + "\n");
