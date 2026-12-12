# WLMS Data Lifecycle, Storage Minimization and Retention Policy

## Objective

Store only information required for conservation, safety, research, accountability and service delivery. Storage growth is not a success metric. The DBA Data Lifecycle engine is read-only: it computes counts and byte totals on demand, returns no record identifiers or media contents, and does not persist its report.

## Data minimization rules

1. Do not record continuous CCTV footage by default. Live streams are transient. Save a short incident snapshot/clip only when an authorized event rule or human operator identifies a genuine conservation/safety need.
2. Do not duplicate uploaded media into extra AI copies. Run inference against the original protected asset or a bounded temporary working file; delete temporary derivatives after processing.
3. Do not retain model prompts, intermediate tensors, embeddings, or generated summaries unless there is a documented operational purpose and explicit retention period.
4. Do not create a new backup for every agent run, data-quality scan, dashboard view, or model inference.
5. Do not persist health/data-quality/lifecycle reports as full snapshots by default. Store only a compact alert/audit event when an operator action or material issue requires accountability.
6. Deduplicate media using SHA-256 metadata. Never auto-delete on hash match alone; two records may legitimately refer to the same evidence.
7. Collect GPS only when necessary for a field report or conservation workflow. Keep sensitive species locations access-controlled and out of public analytics.
8. External master-data source files are not copied indefinitely. Keep source identifier, licence/provenance, retrieval date and checksum; retain an import artifact only where licence, audit or reproducibility requires it.

## Proposed default retention schedule (requires policy approval before enforcement)

| Data | Default handling | Retention |
|---|---|---|
| Master Species / taxonomy | One canonical record with provenance and reviewed version changes | While authoritative; retain only necessary change history |
| Confirmed wildlife incident record | Keep the structured record; avoid duplicating media | Review after 5 years; legal/research hold overrides |
| Raw field photos/audio | Private by default; link to a verified case/observation | 365 days unless case/evidence hold applies |
| Unlinked/orphan media | Candidate for review, not automatic deletion | Review after 30 days |
| Camera event snapshots | Event-based only; no continuous recording | 30 days unless promoted to an incident |
| AI temporary files | Ephemeral working storage | Delete after inference/job completion; hard cap 24 hours |
| Routine operational logs | Minimize payload; never include secrets or sensitive GPS | 30 days |
| Security/audit events | Keep actor, action, object reference and timestamp; no full record copies | 180 days, subject to legal/security requirements |
| Data-quality/health reports | On-demand output, not stored by default | No report retention |
| Database backups | Only approved recovery set; encrypted and access-separated | One current recovery point plus one last-known-good point; older copies only if an approved RPO/RTO or legal need requires them |

The schedule is a proposed baseline, not a self-executing deletion instruction. Jurisdictional evidence, public-record, research ethics, donor, and agency requirements must be checked before activation.

## Backup policy — minimum necessary, recoverable, tested

- Back up the database, not every media file repeatedly. Media storage should use immutable object/version retention only if needed for evidence; otherwise use a single managed copy and metadata checksums.
- Keep only the recovery points required by the approved recovery objective. Do not retain unlimited daily dumps.
- Encrypt backups, isolate credentials, restrict access, and verify checksums.
- A backup is not considered valid until a restore has succeeded in an isolated disposable environment.
- Never restore over production during a test. A restore drill must use a separate database and bounded resource quota.
- Backup manifests must be authenticated independently; a SHA-256 match alone does not prove who created the manifest.
- Before deleting an older backup, verify that the remaining recovery set is complete and that no legal hold applies.

## Agent execution boundaries

The Data Lifecycle engine:
- runs fixed, parameterized aggregate queries in a read-only transaction;
- applies statement/lock timeouts and bounded retention parameters;
- reports counts/bytes only, without listing sensitive records;
- does not write a snapshot, copy files, delete records, or create backups;
- marks unreferenced media as candidates only because unknown external references may exist.

Any future cleanup operation must have: dry-run preview, explicit target and cutoff, reference/hold check, fixed allowlisted code, bounded batch size, separate approval, audit metadata, and a postcondition check. It must not accept arbitrary SQL or model-generated deletion plans.

## Current implementation truth

- Existing CAMERA_SNAPSHOT_RETENTION_DAYS defaults to 30 and the repository includes a camera-event cleanup command. Confirm its scheduler and legal-hold behaviour before relying on it.
- The new /api/admin/database/data-lifecycle endpoint is a read-only inventory of media bytes, unreferenced-media candidates, old audit events and old camera events.
- It does not enforce the proposed 365/180/30-day rules and does not remove anything.
- The lifecycle report is generated on demand and not persisted. A small audit event records that an administrator ran the inspection; it contains only aggregate counts.
- Media uploads and audit rows may still accumulate until a separately reviewed retention executor is implemented.
