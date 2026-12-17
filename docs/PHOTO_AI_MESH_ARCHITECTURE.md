# WLMS Photo-to-AI-to-Human-Verification Architecture

**Specification:** v1.0  
**Status:** Approved design baseline; implementation not yet complete  
**Scope:** Mobile capture, offline delivery, Android peer mesh, media ingestion, AI inference, human verification, and durable wildlife records.

## 1. Accepted decisions

These decisions were confirmed by the project owner and are normative for this architecture:

1. **Mesh transport:** Android Wi-Fi Direct with application-level multi-hop Store-and-Forward routing.
2. **Relay consent:** A receiving/relay device must obtain explicit user permission before forwarding another device's capture.
3. **AI execution:** Server-side inference is the primary path. Mobile devices capture, queue, transfer, and display status; heavyweight models are not required on phones.
4. **Human review:** Two levels—local reviewer followed by central wildlife expert for final expert confirmation.
5. **Retention:** Canonical media and research records are retained on the WLMS server under an approved retention policy. Relay devices retain only temporary encrypted transfer data and clean it after server receipt is acknowledged.

## 2. Architectural invariants

- A capture receives one stable, globally unique capture_id at the originating device. It does not change during retries, relays, or server synchronization.
- Internet upload and Mesh delivery converge on the same authenticated server-ingestion pipeline.
- A capture is not considered delivered until the server has durably stored the media and committed its metadata/observation record, then issued an acknowledgement.
- Every transfer and processing operation is idempotent. Replays and retries must not create duplicate observations, samples, or predictions.
- Original media is immutable. Derivatives, crops, thumbnails, and normalized images are separate assets.
- AI predictions, community suggestions, local review, expert confirmation, and official taxonomy records are distinct evidence states.
- AI output never becomes a verified wildlife fact automatically and never directly triggers a deterrent, emergency dispatch, or public warning.
- Exact coordinates, personal details, and sensitive species locations are role- and consent-controlled.
- No secrets, server IP addresses, SSH usernames, private administrative hostnames, credentials, model weights, or private field images belong in Git.

## 3. End-to-end data flow

### 3.1 Capture on the originating mobile

The mobile application creates a capture envelope containing:

- capture_id and device_id
- original media reference and SHA-256 digest
- media type, byte size, and capture timestamp
- GPS coordinates, accuracy, and location-capture timestamp when permission is granted
- optional voice note and its separate consent
- optional user species hint and field notes
- consent text/version and consent timestamp
- capture signature and schema version

The device stores the original media and envelope in a durable local queue. The queue must survive app restarts and temporary loss of connectivity. A failed sync must never silently discard the capture.

### 3.2 Delivery selection

**Internet available:** upload directly over HTTPS to WLMS.

**Internet unavailable:** retain the capture locally and discover nearby enrolled WLMS Android devices. A peer may receive a relay offer. It forwards only after explicit consent. If consent is declined or no peer is available, the originating device retains the package and retries later.

A device with Internet connectivity may act as a gateway and upload queued packages to the same server-ingestion API.

### 3.3 Mesh transport and multi-hop

Wi-Fi Direct is the first transport. It is not, by itself, a complete arbitrary multi-hop mesh protocol. WLMS must implement an application-level routing and Store-and-Forward layer above the available Android peer transport.

Required modules:

- peer discovery and authenticated device identity
- secure pairing and device enrollment
- explicit relay-consent UI and consent audit
- encrypted, signed capture envelope
- chunked media transfer with resume support
- bounded hop count, expiry, retry/backoff, and route-loop prevention
- relay receipt and end-to-end server acknowledgement
- duplicate suppression using capture_id and media hash
- temporary encrypted relay storage and cleanup after server acknowledgement
- device revocation and key-rotation handling

The relay device must not receive the media decryption key. It forwards ciphertext and bounded routing metadata only. The source device signs the capture; each hop records a signed receipt where supported.

**Compatibility constraint:** Android Wi-Fi Direct group ownership, concurrent connections, vendor behavior, and radio coexistence vary. Do not assume every phone can maintain multiple simultaneous peer links. Implement sequential multi-hop forwarding first, then evaluate concurrent routing on a tested device matrix.

**Initial field target:** validate at least 100 m peer communication in open conditions as an experimental target, not a guaranteed range. Test two-device transfer first, then three-device A→B→C forwarding, interruption/resume, consent rejection, and gateway synchronization.

Wi-Fi Aware or Nearby Connections may be evaluated later as optional transport adapters. They must not become mandatory dependencies for the first release.

### 3.4 Server ingestion

Both direct Internet upload and gateway upload enter one server pipeline:

1. authenticate/enroll the originating device and validate its signature;
2. validate consent, schema version, media type, size, and request limits;
3. verify the media checksum and safely store the original in private persistent storage;
4. create or resolve the MediaAsset record;
5. idempotently create the WildlifeObservation and VerificationSample;
6. persist the delivery receipt and enqueue AI processing;
7. issue a server acknowledgement only after durable storage and database commit.

A retry with an existing capture_id returns the existing capture result rather than creating a second observation. Media hash equality alone must not merge two distinct real-world captures; it is a duplicate-evidence signal, not the sole event identity.

Suggested delivery states:

local_queued → peer_discovered → relay_consent_pending → relaying → gateway_queued → server_receiving → server_received → processing → completed

Terminal or recovery states include consent_declined, retry_waiting, delivery_failed, expired, and needs_attention.

## 4. AI orchestration and model hub

AI inference runs asynchronously on the server after media ingestion. The capture API must return promptly and expose a processing status rather than waiting for model execution.

### 4.1 Processing stages

1. **Media quality gate:** format, corruption, resolution, blur, darkness, and usable-image assessment.
2. **Animal-region detection:** use the configured detector (currently the optional SPARROW service) to identify candidate animal/person/vehicle regions. Detection is not species identification.
3. **Species classification:** connect a pinned SpeciesNet classifier worker to detector crops using a fixture-tested adapter compatible with the exact upstream release.
4. **Optional specialist routing:** invoke other approved models only when the orchestrator determines they add value for the candidate taxon or task.
5. **Prediction aggregation:** preserve model disagreement, unsupported labels, uncertainty, and abstention; never treat a missing model response as a negative prediction.
6. **Human-review routing:** low-confidence, unsupported, conflicting, poor-quality, and high-conservation-risk cases require human review.

SpeciesNet is the primary species-classification candidate. MegaDetector/SPARROW performs region detection; do not run a second full MegaDetector pass behind the live API when the existing detector already supplies boxes. YOLO, CLIP/SigLIP, audio models such as BirdNET/Perch, and other providers remain optional, versioned adapters—not mandatory dependencies.

### 4.2 Prediction provenance

Every model execution must record:

- inference job ID and capture/media ID
- provider, model name, exact version, artifact revision, and SHA-256
- taxonomy/label-map version and country/geographic context
- preprocessing and crop/detection references
- raw candidate labels, scores, boxes, and calibrated confidence where available
- start/end timestamps, duration, resource usage, and execution status
- error, timeout, retry, and abstention reason

A model score is not automatically a calibrated probability or local accuracy claim. Nepal/Pokhara performance must be measured on a human-labelled, camera/site-separated holdout set with per-class precision/recall, confusion, abstention, latency, CPU, and memory metrics.

## 5. Human verification workflow

The local reviewer checks image usability, location/time context, likely species, and report completeness. The local reviewer may request more information, suggest/correct a candidate, mark uncertain, or escalate. The central wildlife expert performs the final expert confirmation/correction for records that require authoritative species identification.

Suggested states:

- unverified
- ai_predicted
- local_review_pending
- local_reviewed
- expert_review_pending
- expert_confirmed
- human_corrected
- uncertain
- rejected

A local review is not equivalent to central expert confirmation. Every decision stores reviewer identity/role, timestamp, decision, rationale/evidence, taxonomy reference, and prior state. Corrections append history; they do not overwrite the original AI prediction. Public alerts and sensitive downstream actions must use only the evidence level explicitly approved by their policy.

## 6. Logical data model

Reuse the existing PostgreSQL media_assets and app_records foundation where it is suitable. Add normalized tables only when query, integrity, concurrency, or retention requirements justify them. The logical records are:

| Logical record | Purpose |
|---|---|
| MediaAsset | Canonical original and derivative media metadata, hash, storage key, access class |
| WildlifeObservation | One field observation linked to a stable capture |
| MeshDelivery | Per-hop relay attempts, consent, receipts, route state, and expiry |
| AIInferenceJob | Durable, idempotent asynchronous work item |
| AIModelExecution | Actual model invocation, version, runtime, and outcome |
| SpeciesPrediction | One or more model candidates with confidence and provenance |
| VerificationSample | Human-review work item linked to media and observation |
| HumanVerification | Local and central reviewer decisions and append-only history |
| AuditEvent | Security- and workflow-relevant state changes |

Do not store duplicate media bytes in PostgreSQL or create per-agent shadow databases. Store large files in private media storage and keep references/metadata in PostgreSQL.

## 7. API boundaries

The following are proposed contracts, not claims that these routes already exist:

- POST /api/mesh/enroll — enroll a device and establish its public identity.
- POST /api/mesh/deliveries — register a bounded relay/delivery envelope.
- POST /api/mesh/acknowledgements — submit signed hop or server receipts.
- GET /api/mesh/sync-status — retrieve authorized delivery status.
- POST /api/observations/captures — canonical capture-ingestion contract for online and gateway delivery.
- GET /api/ai/jobs/:id — retrieve processing status.
- GET /api/observations/:id/predictions — retrieve authorized predictions.
- POST /api/reviews/:id/decision — record a role-authorized review decision.

Existing routes should be adapted incrementally. Avoid introducing a parallel public upload/report pipeline. All APIs require bounded inputs, rate limits, authorization, idempotency, audit, and privacy-aware responses.

## 8. Security, privacy, and retention

- Device private keys stay in Android Keystore; server stores only public identity/registration data and revocation state.
- Encrypt capture packages end-to-end. Relays see only ciphertext and minimum routing metadata.
- Use TLS for all Internet communication and authenticated, signed acknowledgements.
- Enforce device enrollment, revocation, replay protection, expiry, and bounded hop counts.
- Apply independent consent to photo, audio, location, and relay participation.
- Restrict exact farm and sensitive-species coordinates by role; public views use generalized locations.
- Keep original server media under an approved long-term retention policy. Relay copies/chunks are temporary and are deleted only after verified server acknowledgement or an explicitly defined expiry/recovery procedure.
- Define deletion requests, legal holds, backup lifecycle, and audit retention before production activation.
- No AI-only decision may activate sirens, deterrents, emergency calls, or public warnings.

## 9. Current repository baseline and confirmed gaps

This section records code-level findings from the main branch audit. Runtime facts are separately identified and must not be inferred from source code alone.

### Already present in main

- React/Vite installable web application and browser/PWA offline capture queue.
- IndexedDB-based capture storage and online retry flow.
- Private media upload API, SHA-256 metadata, and persistent media volume configuration.
- WildlifeObservation and VerificationSample creation for public/field capture.
- PostgreSQL-backed durable agent-task/orchestration foundation.
- Human-review and reviewer-confirmation paths.
- Optional SPARROW general-animal detection API.
- Isolated SpeciesNet evaluation instructions and output adapter scaffold.

### Not yet demonstrated as a complete production workflow

- The public capture hook creates a wildlife-recognition task with modelExecution: not_configured and moves it to waiting_human; it does not invoke SpeciesNet.
- The current /api/ai/analyze endpoint calls SPARROW /v1/detect and reports general_animal_detection; it does not perform SpeciesNet species classification.
- SpeciesNet detector-to-classifier schema conversion, pinned worker service, durable inference-job execution, and prediction persistence are not connected end-to-end.
- Local reviewer and central expert are not yet established as separate, enforced verification tiers.
- No Android Capacitor/Kotlin Wi-Fi Direct bridge, peer enrollment, relay-consent flow, multi-hop routing, or mesh delivery protocol was found in the audited main source.
- Current offline queues upload directly when Internet returns; they do not forward to nearby phones.
- No dedicated mesh delivery or species-prediction data model was found in the current database entity inventory.
- The optional SPARROW Compose service is separate from SpeciesNet; the latter must not be assumed to run merely because a Python package/environment exists on the host.
- Broad media retention enforcement and relay-device cleanup are not yet implemented.

### Runtime evidence boundary

A recent operator-led production check confirmed two uploaded JPEG files in the private media volume, two corresponding media_assets rows, two WildlifeObservation rows, and two VerificationSample rows. Both observations were Unverified, pending, and verified=false. This proves media ingestion and review-record creation for those samples; it does not prove SpeciesNet execution.

A separate Python environment on the server was reported to contain SpeciesNet and CPU-only PyTorch. Its presence does not establish that the running API invokes it. Runtime model artifacts, exact versions, checksums, and actual inference output still require a controlled smoke test.

### Review-branch additions (not yet merged or runtime-verified)

The current review branch adds the following implementation pieces:

- A separate CPU-only SpeciesNet worker that claims durable `wildlife_ai_jobs`, invokes the pinned SpeciesNet v4.0.3 CLI, and persists model output without changing verified species fields.
- The policy adapter now reads the official SpeciesNet full-ensemble fields `prediction`, `prediction_score`, and `prediction_source`; it also supports the processed-classification shape observed in WLMS field testing. Raw top-five classifier candidates are display-only and never determine the 79% gate.
- A valid species-lineage prediction at or above 0.79 may be shown as AI-only/unverified. Roll-ups, detector-only labels, missing source/score, model failures, and below-threshold predictions require expert review.
- The farmer-facing report token is sent in the `x-wlms-report-token` header, not in a URL. The generated token is retained in the offline queue and redacted from API logs.
- Node and Python policy tests have been added to CI. Their current run results and a real one-image worker smoke test are still required before activation.

The worker is an optional Compose profile named `speciesnet`; it is not started by the default Compose profile. Its model cache must be populated and verified before the worker is started. The configured SHA-256 values are recorded as expected provenance values, not represented as verified runtime hashes until the mounted artifacts are actually checked.

## 10. Delivery plan and acceptance gates

### Phase 0 — baseline and contract
- Confirm main source, deployment configuration boundaries, schema, roles, existing tests, and open PR inventory.
- Keep private deployment addresses and usernames out of repository files.
- Record the current behavior and test baseline.
- No production database mutation or deployment in this phase.

### Phase 1 — server-side Photo-to-AI
- Pin and verify SpeciesNet runtime/model artifacts in a separate controlled cache.
- Build and fixture-test the detector-box-to-SpeciesNet classifier adapter.
- Add durable, idempotent inference jobs, bounded workers, retries, and failure states.
- Persist predictions and full provenance without changing verified species fields.
- Test actual one-image inference and a Nepal-labelled, camera/site-separated evaluation set.



### Farmer-facing SpeciesNet report and confidence gate

- A successfully uploaded capture must create a durable inference job automatically; the app must show the capture as received/analysing immediately and then refresh the same capture's report when inference completes.
- The confidence threshold is **79% (0.79)**. A usable, unambiguous species-level prediction at or above this threshold may be shown as an AI identification, clearly labelled as AI-generated and not expert-certified.
- Any prediction below 79%, an unknown/blank result, a taxonomic roll-up only (for example, mammal rather than a species), multiple materially competing candidates, detector/classifier disagreement, poor image quality, or model error must be escalated to expert review. These cases must never be marked as a final species identification before an authorized expert confirms or corrects them.
- While expert review is pending, the farmer receives an interim report with a clear “विशेषज्ञ प्रमाणीकरण आवश्यक” status. It may show the tentative AI candidates and their scores, but must state that they are not final/verified. Do not hide the report merely because review is pending.
- Once an authorized expert confirms or corrects the label, update the same report and notify the submitting farmer in the app. Store reviewer identity, decision, timestamp, evidence/notes, model version, taxonomy version, and prior AI result in an append-only review history.
- Confidence must be read from the SpeciesNet processed species-level output, not a detector score or a raw candidate score. A class-level/taxonomic roll-up must not be presented as a species prediction. Missing or invalid confidence is treated as requiring expert review.
- The 79% threshold is an operational escalation rule, not a claim that predictions at 79% are 79% accurate. It must be evaluated against a labelled Nepal wildlife validation set before production reliance.
- AI output must never set `verified=true`, overwrite the canonical verified species field, trigger a public wildlife alert, or activate deterrent hardware. Only the authorized human verification workflow can do those things.

### Phase 2 — two-tier human verification
- Define separate local-reviewer and central-expert permissions.
- Add explicit review decisions, append-only history, evidence, and escalation.
- Preserve existing confirmation and dataset curation behavior; add regression tests.

### Phase 3 — Android mesh foundation
- Add a native Android bridge to the existing mobile shell only after confirming the actual APK/web wrapper and build pipeline.
- Implement device enrollment, key storage, peer discovery, consent, and two-phone encrypted transfer.
- Test denial, revocation, interruption, resume, and battery/storage limits.

### Phase 4 — multi-hop and gateway
- Implement bounded sequential A→B→C Store-and-Forward.
- Add signed receipts, idempotency, route-loop protection, gateway discovery, and server acknowledgement.
- Delete temporary relay data only after receipt; prove no duplicate observations on retries.

### Phase 5 — integrated field acceptance
- Test online direct upload and offline multi-hop in the field.
- Test model inference, review escalation, expert confirmation, privacy permissions, and retention.
- Measure actual transfer range, reliability, AI latency/resources, and per-species evaluation.
- Enable production behavior only after explicit owner approval and a tested rollback plan.

## 11. Non-goals for the first release

- Running large species models on every mobile device.
- Assuming Wi-Fi Direct alone provides a general multi-hop mesh.
- Automatically relaying photos without user consent.
- Treating model confidence as expert confirmation.
- Training a new foundation model from scratch.
- Downloading full public datasets or model weights into Git/PostgreSQL.
- Activating physical deterrents or emergency calls from raw AI predictions.
- Replacing the current database wholesale before a schema and migration rehearsal.

## 12. Definition of done

The architecture is implemented only when an offline capture can travel through an explicitly approved multi-hop path, arrive once at the server with verified integrity, receive a durable acknowledgement, run a real versioned SpeciesNet inference, preserve prediction provenance, pass through local review and central expert confirmation, and appear as a verified record without exposing sensitive location or personal data to unauthorized users.
