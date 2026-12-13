import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { verifyBackupArtifact } from "../src/dba-backup.js";

test("backup verifier confirms database, size and checksum without mutation", async () => {
 const root=await mkdtemp(path.join(tmpdir(),"wlms-backup-"));
 try {
  const bytes=Buffer.from("disposable pg dump fixture");
  await writeFile(path.join(root,"nightly.dump"),bytes);
  const manifest={format:"pg_dump_custom",database:"wlms_test",fileName:"nightly.dump",sizeBytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),createdAt:"2026-12-12T10:00:00.000Z"};
  const result=await verifyBackupArtifact({backupRoot:root,manifest,expectedDatabase:"wlms_test",now:new Date("2026-12-12T11:00:00.000Z")});
  assert.equal(result.verified,true);assert.ok(result.checks.includes("sha256_match"));
 } finally { await rm(root,{recursive:true,force:true}); }
});
test("backup verifier rejects path traversal, wrong database and checksum mismatch", async () => {
 const root=await mkdtemp(path.join(tmpdir(),"wlms-backup-"));
 try {
  const bytes=Buffer.from("fixture");await writeFile(path.join(root,"good.dump"),bytes);
  const base={format:"pg_dump_custom",database:"wlms_test",fileName:"good.dump",sizeBytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),createdAt:"2026-12-12T10:00:00.000Z"};
  await assert.rejects(()=>verifyBackupArtifact({backupRoot:root,manifest:{...base,fileName:"../outside.dump"},expectedDatabase:"wlms_test"}),/filename/);
  await assert.rejects(()=>verifyBackupArtifact({backupRoot:root,manifest:base,expectedDatabase:"production"}),/identity/);
  await assert.rejects(()=>verifyBackupArtifact({backupRoot:root,manifest:{...base,sha256:"0".repeat(64)},expectedDatabase:"wlms_test"}),/checksum/);
 } finally { await rm(root,{recursive:true,force:true}); }
});
