# WLMS Photo Data Lifecycle

This document describes the implemented local-device lifecycle and the safeguards that still require staging verification. It does not authorize production deletion or change server-side evidence retention.

## Capture states

- `draft`: the user is still preparing a capture. Keep its photo/audio blobs and report details on the device.
- `pending`, `uploading`, `retry`, `failed`: retain the queued material so the user can retry or correct the submission. Never expire these records automatically.
- `synced`: the server has acknowledged the report submission. Remove local photo/audio blobs and replace the full local payload with the report access token only. Keep the report status/result so the farmer can reopen the report.
- Synced local receipts expire after seven days. Expiry is evaluated when the offline report sync routine runs; it is not a guaranteed background timer.
- Invalid or missing timestamps are retained rather than treated as expired.

## Server-side evidence

- The original uploaded photo remains server-side evidence. This change does not delete canonical media, observations, verification samples, AI jobs, or audit events.
- AI crops, temporary inference files, raw outputs, orphaned media and backup retention still need a separately approved lifecycle and staging validation.
- Do not delete an unreferenced media asset solely because it looks orphaned. Reconcile references across observations, verification samples, camera events, AI jobs and other application records first, and preserve evidence pending human review.

## Security and privacy

- Public report retrieval continues to use the high-entropy report access token. The local receipt retains that token for up to seven days; the server stores only its hash.
- The local receipt deliberately excludes GPS, notes, submitter details, consent metadata, and media URLs after server acknowledgement.
- Pending and failed submissions retain their payload and media locally because deleting them would risk losing an unsubmitted report.
- The seven-day local receipt window is a product default, not a legal evidence-retention period for server records.

## Verification still required

1. Test a successful upload and confirm the local IndexedDB record contains only the receipt fields.
2. Test offline, retryable server error, permanent validation error, and browser restart; pending/failed data must remain recoverable.
3. Test report polling and reopening during the seven-day receipt window.
4. Confirm expired synced receipts are pruned and malformed timestamps are retained.
5. Separately audit server-side orphan media and agree an evidence retention schedule before any deletion automation is enabled.
