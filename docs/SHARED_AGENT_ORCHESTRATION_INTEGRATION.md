# Shared WLMS Agent Orchestration — DBA, Project Director and Human Review Integration

## Reuse policy

This integration selectively reuses the DBA and Project Director modules from PR #21. It does not merge PR #21 wholesale and does not replace the central Orchestrator. The shared PostgreSQL task/event/handoff tables remain the only cross-agent task history. DBA approval decisions remain in their own domain tables and are not collapsed into engineering approvals or generic agent task approval metadata.

## Integrated agent capabilities

- `database-management`: fixed-catalogue, read-only database health (dedicated observer pool), data quality, data lifecycle, Master Species catalogue lookup, and bounded DBA intent dispatch.
- `orchestrator`: evidence-gated Project Director roadmap and agent status.
- DBA requests for a roadmap are delegated as a durable child task from `database-management` to the Orchestrator's `project_roadmap` capability. Delegation is server-authorized; the DBA agent cannot choose arbitrary targets.
- DBA approval requests use the existing fixed operation catalogue and durable approval records. The approval workflow is available only when a separate DBA-control connection is configured. Approval records do not execute SQL, migrations, restores, or repairs.

## Human Verification integration

- A new field/public capture continues to create the existing `WildlifeObservation` and `VerificationSample` records.
- The capture hook creates an idempotent shared task linked to both records and moves it to `waiting_human`. It records that model execution is not configured; it does not invent an AI prediction.
- The existing `verificationGame.confirmLabel/overrideLabel` workflow remains the only authority that marks the sample and observation verified and creates the reviewed `DatasetRecord`.
- After that existing human review succeeds, the callback completes only the waiting task linked to that exact `VerificationSample`, recording reviewer identity and the final label. Votes/consensus alone do not complete the task.

## Notification Outbox integration

- The existing `notifyVerifiedMonkey` path remains the sole source of reviewer-confirmed monkey alerts.
- It uses the existing `enqueueSitePush` function and canonical `notification_deliveries` outbox; no second queue or direct provider send was added.
- The task event records only bounded outbox metadata (configured/queued/eligible) after human verification.
- Push delivery remains limited to users with an existing push subscription and occurs only after the existing reviewer-confirmed monkey workflow. The existing subscription is the channel opt-in; this does not create a new generic notification-send capability. SMS, phone calls, WhatsApp, emergency dispatch, device control, and sirens remain inactive.

## Database and deployment boundaries

- DBA run/finding/approval/decision tables are added additively to the current schema loader.
- PR #21's versioned migration runner and role-provisioning flow were not copied into API startup. The main branch still uses its current schema bootstrap; no production database migration was run by this PR.
- The optional observer and control pools require separate credentials. The aggregate-only observer view and manual least-privilege group grants are documented in `server/sql/dba-role-provisioning.sql`. Without those credentials, observer diagnostics and DBA approval operations return unavailable rather than falling back to the broad application pool.
- No automatic DBA executor exists. Approval is evidence of a human decision, not permission to run arbitrary SQL.
- No merge, production deployment, Azure changes, or external notification delivery was performed as part of this integration.

## Tests

- Retained PR #21 regression tests for DBA approvals, policy, read-only diagnostics, data quality, lifecycle, Master Species and Project Director.
- Added tests for server-derived site scope, authorized handoff policy, unverified wildlife claims, and task completion only after the existing human-review callback.
