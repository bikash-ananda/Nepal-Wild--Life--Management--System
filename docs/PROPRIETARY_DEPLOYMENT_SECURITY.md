# WLMS Proprietary Source and Deployment Authorization

**Status:** Signed-entitlement verification, API enforcement hooks, revocation configuration, audit events, owner email alerts, and an offline issuer have been added to the review branch. Enforcement remains opt-in and is not active on production.
**Scope:** Repository access, official WLMS deployments, installation authorization, security alerts, evidence preservation, and license enforcement.

## 1. Ownership and licensing boundary
- WLMS first-party source code is proprietary and all rights are reserved by its owner, subject to applicable law and any separate written agreements.
- No person receives permission to copy, deploy, modify, redistribute, sublicense, or commercially operate WLMS merely by viewing a repository, receiving an APK, contributing a patch, or using a public-facing report form.
- Third-party libraries, model weights, datasets, taxonomies, and services remain subject to their own licenses and terms. WLMS must maintain a component/model/dataset license inventory and must not claim ownership of third-party materials.
- This specification is not a substitute for jurisdiction-specific legal review. The final license and enforcement notices should be reviewed by qualified Nepal counsel before external distribution.

## 2. Two independent protection layers
### 2.1 Source-code access
- Keep the GitHub repository private.
- Grant access only to named, approved accounts using least privilege.
- Review collaborator/team access periodically and revoke access promptly when no longer needed.
- Protect main: require pull requests, at least one approving review, Code Owner review, stale-approval dismissal, resolved conversations, and no force-push or branch deletion.
- Keep production deployment credentials out of GitHub source and ordinary logs. Use narrowly scoped GitHub Actions environments/secrets and owner-controlled approvals for production.
- Record access reviews and changes in an owner-controlled audit record.

GitHub privacy and branch protection govern access to GitHub-hosted source. They cannot detect a private clone that is subsequently copied or run elsewhere.

### 2.2 Official service/deployment authorization
Every official WLMS installation must register with the owner-controlled authorization service before it can access protected official APIs or receive official updates.

A deployment registration should contain only:
- random deployment identifier;
- product/edition and deployment environment;
- registered organization/operator identity and approved contact;
- issue/expiry timestamps and authorization status;
- public key or certificate fingerprint for the deployment;
- approved capability set and deployment version;
- audit timestamps and revocation reason code.

Do not register farmers' identities, exact farm GPS, wildlife media, SSH addresses, passwords, or private server usernames in the licensing service.

## 3. Signed authorization protocol
- The owner-controlled licensing service issues a signed, short-lived deployment entitlement after manual approval and written terms acceptance.
- The signing private key stays in a dedicated secret manager or hardware-backed key service; it is never stored in the repository, APK, Docker image, or deployment host.
- Each deployment receives a unique key pair. Private keys are generated and retained by that deployment in an OS keystore or protected secret store; the licensing service stores the public key only.
- Official API gateways validate entitlement signature, audience, product, deployment ID, expiry, capability, and revocation/freshness policy.
- Use short-lived access tokens and bounded offline grace leases so temporary Internet outages do not abruptly disable field reporting. The grace period and emergency override must be owner-configurable.
- Rotate signing keys with key IDs and overlapping verification windows. Support emergency revocation and re-issuance.
- Do not use a static shared API key embedded in the mobile app. Mobile clients are untrusted and can be inspected or modified.
- Do not make farmer emergency reporting or safety-critical functions fail solely because a licensing check service is temporarily unavailable. Define a restricted, auditable degraded mode.

## 4. Authorization lifecycle
States: pending, active, suspended, expired, revoked, and grace.
- pending: registration received; protected official capabilities unavailable.
- active: owner approved; signed entitlement valid.
- suspended: temporary owner hold; protected capabilities restricted under documented policy.
- expired: entitlement validity ended; renewal required.
- revoked: owner terminated authorization; reject new sessions and refreshes.
- grace: licensing service unreachable; continue only the explicitly approved limited capability set until the bounded lease expires.

Required owner actions: review operator and intended use; accept written terms; approve capabilities and expiry; issue entitlement; review renewals and events; suspend or revoke with reason and audit trail.

## 5. Abuse signals and alerting
Generate security events for repeated invalid/expired/altered/revoked entitlement attempts; deployment identity or key mismatch; suspicious replay; unexpected registration or key rotation; excessive failed authentication or API volume; production deployment without owner approval; and changes to licensing policy or signing keys.

Each event should include event ID, UTC timestamp, deployment ID if known, event type, severity, policy version, request correlation ID, coarse network metadata where lawful, and evidence hash. Never include access tokens, secret values, full farmer payloads, exact wildlife coordinates, or raw media.

Baseline alert channel: owner email. Optional second channel may be configured and tested by the owner. Deduplicate repeated events, rate-limit notifications, and provide a secure owner dashboard. Distinguish confirmed policy violations from suspicious signals and benign connectivity failures.

Alerts are indicators, not proof of infringement. Do not automatically accuse or publicly identify an operator.

## 6. Evidence and legal response
1. Preserve relevant, access-controlled logs and cryptographic hashes with UTC timestamps.
2. Record the detection rule, source system, confidence/limitations, and chain of custody.
3. Correlate only data lawfully collected and necessary for the investigation.
4. Have the owner review the evidence; do not automatically revoke a deployment solely on a weak anomaly.
5. If warranted, send a factual written notice identifying the protected work, observed conduct, applicable license terms, requested remedy, and response deadline.
6. Escalate to qualified Nepal counsel and the relevant platform/provider through formal processes when appropriate.
7. Retain evidence under a documented retention schedule and legal hold; restrict access to authorized personnel.

No automated system can reliably detect every offline copy, modified fork, or independently hosted deployment. Detection is strongest at official WLMS APIs, update distribution, and owner-managed services. Do not represent telemetry as universal piracy detection.

## 7. Privacy, resilience, and operational safeguards
- Publish a concise privacy notice for deployment telemetry and define lawful basis, purpose, retention, access, and deletion.
- Minimize IP/network data; apply retention limits and role-based access.
- Protect licensing endpoints with TLS, request authentication, replay protection, rate limits, and audit logs.
- Keep licensing infrastructure separate from the primary wildlife reporting database and media storage.
- Do not store or duplicate photo/video evidence in the licensing system.
- Maintain a documented owner break-glass process, recovery keys, backup/restore test, and key-compromise response.
- Never remotely erase a customer's system or data. Revocation controls access to owner-operated services and updates; data handling follows the contract and applicable law.

## 8. Implementation phases and acceptance gates
### Phase A — repository and release controls
- Verify repository collaborators and teams; remove unapproved access.
- Enable main branch protection and Code Owner review.
- Protect production deployment environment with owner approval.
- Verify no credentials or sensitive server details are committed.

### Phase B — authorization service
- Design entities for deployments, entitlements, keys, revocations, and security events.
- Implement owner approval UI/API and signed entitlement issuance.
- Implement API middleware validation, bounded offline grace, revocation, rotation, and audit.
- Test forged token, expired token, revoked key, replay, wrong audience, clock skew, service outage, and valid grace mode.

### Phase C — monitoring and owner alerts
- Add security event pipeline, deduplication, alert preferences, and owner dashboard.
- Test alert delivery and failure/retry behavior.
- Verify logs contain no secrets or unnecessary personal/wildlife data.

### Phase D — controlled rollout
- Test in staging with a non-production deployment.
- Confirm emergency reporting and offline queues remain safe and available.
- Conduct security review and legal review.
- Obtain explicit owner approval before enabling enforcement on production deployments.

## 9. Non-goals and limitations
- This does not make a private Git clone impossible to copy.
- This does not detect every unauthorized offline installation.
- This does not grant WLMS ownership of third-party models, datasets, or dependencies.
- This does not automatically establish that a suspicious event is a legal violation.
- This does not authorize destructive remote actions or collection of unnecessary personal data.

## 10. Implemented code in the review branch

The following code has been added on the WLMS review branch. It is not yet merged or deployed:

- `server/src/deployment-authorization.js`: Ed25519 signature verification, product/audience checks, expiry, bounded grace, owner revocation checks, and request gating.
- `server/scripts/generate-wlms-license-keys.mjs`: creates an Ed25519 key pair. The private key is written with restrictive permissions and must remain on an owner-controlled offline machine.
- `server/scripts/issue-wlms-license.mjs`: issues a signed, time-limited WLMS deployment entitlement using the offline private key.
- `server/schema.sql`: stores deduplicated deployment authorization security events.
- `server/src/server.js`: gates API requests when enforcement is enabled, records authorization failures, sends an owner email alert when SMTP and the owner alert address are configured, and exposes an admin-only audit view at `GET /api/admin/security/deployment`.
- `docker-compose.yml` and `.env.example`: expose the configuration variables without storing license secrets in Git.

The public health endpoint reveals only whether enforcement is enabled and its broad status. Owner-only diagnostics require an authenticated administrator. Security event records omit request query strings, tokens, farmer data, exact GPS, and media.

### Request policy

- A valid, unexpired entitlement with the `api:official` capability authorizes the official API.
- During the signed grace window, only public photo upload, public photo capture, and private photo-report retrieval are allowed, and the entitlement must include the report capabilities.
- The health endpoint, administrator login, and authenticated administrator security-status endpoint remain available for diagnostics.
- Owner revocation is performed by adding a license ID or deployment ID to `WLMS_REVOKED_LICENSE_IDS` or `WLMS_REVOKED_DEPLOYMENT_IDS`, then restarting the API with the updated environment.
- Invalid, missing, expired-beyond-grace, revoked, or wrong-scope entitlements are denied for protected service operations.

### Owner key and entitlement preparation

Run key generation on a trusted owner-controlled computer, not on the production server:

```sh
mkdir -p /secure/wlms-license-keys
chmod 700 /secure/wlms-license-keys
node server/scripts/generate-wlms-license-keys.mjs /secure/wlms-license-keys
```

Keep `wlms-license-private.pem` offline. Never upload it to GitHub, copy it to the API host, put it in an APK/container, or send it in chat. Transfer only the public key and the signed entitlement through the approved secret-management process.

Issue an entitlement locally (the deployment ID is an owner-chosen label, not a server address or username):

```sh
node server/scripts/issue-wlms-license.mjs \\
  --private-key /secure/wlms-license-keys/wlms-license-private.pem \\
  --deployment-id wlms-official-production-01 \\
  --days 90 --grace-hours 24 > /secure/wlms-license-keys/deployment.license
```

Configure the official API environment through the server's protected secret mechanism:

- `WLMS_LICENSE_ENFORCEMENT=true`
- `WLMS_DEPLOYMENT_LICENSE`: complete signed token from the offline issuer
- `WLMS_LICENSE_PUBLIC_KEY`: base64-encoded PEM public key
- `WLMS_SECURITY_ALERT_EMAIL`: owner-controlled alert mailbox
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`: existing SMTP delivery settings

Do not paste the token, key, or production environment values into GitHub issues, pull requests, logs, or chat. Keep enforcement false until the signed entitlement has been installed and the staging acceptance tests pass. Production activation requires a separate explicit owner approval.

### Current limitations

- The authorization is verified locally by the official API; there is not yet a separate always-online central licensing server or live external deployment registry.
- Revocation list changes take effect after the API receives the updated environment (normally by a controlled restart).
- Owner email alerts are sent only when SMTP and the owner mailbox are configured. Events remain in PostgreSQL if delivery is unavailable.
- Key rotation currently requires a coordinated public-key/token replacement; overlapping multi-key rotation is not yet implemented.
- The implementation does not detect every independently hosted or offline copy and does not prove infringement.
- The offline issuer and verifier require automated CI tests and a staging smoke test before production activation.
