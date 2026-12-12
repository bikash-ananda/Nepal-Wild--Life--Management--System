# WLMS Multimodal AI & Model Hub

**Decision:** Adopt pretrained models, public reference datasets, and replaceable inference runtimes. WLMS will not train a new foundation model from scratch. Local fine-tuning is an evidence-led later step, not a prerequisite for first use.

**Status:** Architecture decision and model-catalog foundation. This document does not mean every listed model is downloaded, licensed for production, running, or validated for Nepal.

## 1. Goals and non-goals

- Reuse established pretrained models and inference engines.
- Keep model runtimes outside the Fastify API process and browser.
- Add or replace a model through a provider adapter without changing observation/review workflows.
- Preserve source media, model/version provenance, raw outputs, normalized predictions, and human decisions.
- Support image/video first, then audio, radar, and voice interaction.
- Keep inference asynchronous and resource-bounded.

Not in scope for the first implementation: training a foundation model, automatic public alerts from predictions, automatic deterrent actuation, or treating model scores as calibrated probabilities.

## 2. Canonical evidence states

These are distinct states in the observation/review lifecycle:

- `unverified_report`: a report or uploaded observation not yet reviewed.
- `ai_predicted`: one or more model predictions exist; no expert has confirmed them.
- `expert_verified`: an authorized reviewer has confirmed the species/observation and recorded the evidence and reviewer.

A model prediction must never promote itself to `expert_verified`, overwrite a verified label, or silently change source evidence. Corrections append a new review decision with actor, time, reason, and prior value. A failed or unavailable model is not a negative detection.

## 3. Model Hub boundaries

1. **Model Catalog / Registry:** stable model ID, provider, task, modality, version, source, code license, weight license, dataset terms, checksum, runtime requirements, lifecycle state, and validation status.
2. **Provider adapters:** isolate model-specific preprocessing, runtime, output parsing, and error handling.
3. **Normalized inference contract:** shared request/result envelope, with task-specific prediction payloads.
4. **Orchestrator:** routes jobs to available providers based on modality, task, resource budget, policy, and model lifecycle.
5. **Evidence store:** media object reference + checksum, capture metadata, model run, raw output reference, normalized predictions, and review decision.
6. **Evaluation service:** holdout metrics, per-site/camera conditions, model comparison, and release gates.
7. **Human review:** the only route to expert-verified wildlife facts.

The model process receives short-lived media access scoped to one job. It does not receive database superuser credentials or unrestricted access to all media.

## 4. Initial image pipeline

1. Validate and privately store the original image; compute SHA-256 and retain capture time, source, site, and GPS accuracy with access controls.
2. Run the existing MegaDetector-compatible animal/person/vehicle gate. The current private SPARROW service is already the first inference path; do not run a duplicate detector if its output is available.
3. Run Google SpeciesNet on the full image or candidate crops, retaining the exact model version, class path, score, and box.
4. Evaluate YOLO26 as an independent detector/provider. Do not assume its general pretrained weights contain Nepal wildlife species classes; verify the exact class map and license. It may initially provide generic detection or a later locally trained detector.
5. Evaluate CLIP and/or SigLIP as image/text embedding and similarity-search providers. Similarity is a retrieval signal, not a species confirmation.
6. Optionally use SAM 2 later for segmentation after detection; segmentation masks are not labels.
7. Store all provider outputs separately. A deterministic fusion step may create an `ai_predicted` candidate and explain agreement/disagreement; it must not mark the record expert verified.

Missing providers are recorded as unavailable, not as a negative vote. Model confidence thresholds are configuration values until calibrated on an untouched holdout set.

## 5. Later modality pipelines

### Audio
- Candidate providers: BirdNET 3.0 and Google Perch v2.
- Preserve original audio, sample rate, channel count, time window, sensor ID, calibration/placement notes, and checksum.
- Store timestamped sound events and species candidates separately from verified acoustic observations.
- Test non-bird mammal coverage, local species coverage, distance, rain, wind, insects, and overlapping calls.
- Check code, weights, and acceptable-use terms for the exact version before deployment.

### Radar
- Define a vendor-neutral ingestion contract for raw file/object reference, sensor metadata, time, coordinate frame, calibration, and derived tracks.
- Keep signal processing and tracking separate from species inference.
- Correlate radar tracks with camera/audio events only by time/space windows and retain uncertainty. Radar detections alone do not establish species identity.

### Voice / AI call bot
- Separate telephony, voice activity detection, speech recognition, dialogue model, and text-to-speech providers.
- Keep call consent, recording notice, retention, language, transcript confidence, and escalation outcome.
- A call bot may create an unverified report and ask clarifying questions; it cannot verify an incident or dispatch physical actions autonomously.

## 6. Canonical provider contract

Each provider adapter exposes:
- immutable descriptor (model ID, version, modality, tasks, license references, artifact checksum, runtime);
- `infer(request)` accepting a validated job ID, modality/task, private media reference or bytes, and minimal authorized context;
- normalized result containing job ID, model ID/version, status, predictions, processing time, warnings, and raw-output reference;
- bounded timeout, memory/concurrency limits, deterministic preprocessing metadata, and structured errors.

A provider must not return only a label. It must preserve source coordinates (bounding box or time interval), score semantics, class taxonomy, and model provenance where applicable. Scores from different models are not directly comparable unless calibrated.

## 7. Data and storage

- PostgreSQL remains the system of record for model metadata, inference runs, predictions, review decisions, permissions, and audit events.
- PostGIS is the future spatial extension for observations and sensor tracks after compatibility tests.
- Object storage holds original images, video, audio, radar files, and large raw model outputs. PostgreSQL stores object key, checksum, MIME type, size, retention, visibility, and provenance.
- pgvector can be evaluated for embeddings in PostgreSQL. Keep embedding model/version and dimensions with every vector; do not mix vectors from incompatible models.
- High-volume observations, detections, and sensor events should become typed/indexed tables after workload measurement. Do not make every event an opaque JSONB document.
- Do not expose exact locations of vulnerable species, nests, dens, or sensitive cameras to public search or model prompts.

## 8. Public data and pretrained assets

Candidate reference sources include GBIF, iNaturalist, eBird, and Wildlife Insights. Each import must record dataset/provider, download date, license/attribution, source record ID, taxonomic backbone/version, geographic uncertainty, and usage restrictions. Public availability does not imply permission to redistribute media or train commercial models.

Do not bulk-copy entire global datasets by default. Start with metadata and legally usable reference subsets for Nepal; retrieve images only where terms permit. Avoid duplicate downloads by checksum and preserve source provenance.

## 9. Evaluation and release gates

- Split evaluation by camera/site/encounter/time, not adjacent frames randomly.
- Include empty scenes, humans, livestock, domestic animals, poor light, rain, occlusion, and rare species.
- Report precision, recall, per-class confusion, false alerts per camera-hour, latency, throughput, memory, and reviewer workload.
- Report metrics by geography and capture conditions; show sample counts and confidence intervals.
- Validate against a human-reviewed holdout set. Keep a previous model available for rollback.
- Require a model card, license review, privacy review, resource benchmark, researcher sign-off, and versioned release before public or operational use.

## 10. Deployment strategy for current infrastructure

The current Azure VM is CPU-only with 2 vCPU and approximately 8 GB RAM. Keep API, PostgreSQL, job queue, catalog, and lightweight orchestration there. Do not place all heavy model runtimes on that VM.

Use a separately provisioned worker (GPU workstation or cloud GPU) for heavy image/audio/video inference. Workers poll a bounded queue, receive scoped object access, and return normalized results. Edge devices may later run lightweight models, but raw media and model outputs must retain consistent provenance.

No model weights should be committed to Git. Store artifacts in a controlled model directory/object store with checksum and license metadata. No model container or GPU runtime is enabled by this architecture document.

## 11. Implementation sequence

1. Catalog and provider contract (this phase).
2. Reconcile current SPARROW + SpeciesNet research adapters with the common contract; add MegaDetector/YOLO26 and CLIP/SigLIP adapters behind feature flags.
3. Add asynchronous job records and normalized prediction persistence without changing the existing human-review gate.
4. Benchmark models on a small, permission-cleared, human-reviewed Nepal image set.
5. Add audio providers (BirdNET/Perch) using the same job/evidence envelope.
6. Add radar ingestion and voice bot as separate modality providers.
7. Add evaluation dashboard, release approvals, and model rollback.

## 12. Acceptance criteria

- A new provider can be registered without changing observation verification rules.
- Every prediction is traceable to media checksum, model ID/version, artifact checksum, and inference run.
- Unavailable or failed models never count as negative votes.
- AI predictions remain unverified until an authorized human decision.
- License and data provenance are visible before a model can be enabled.
- Model worker resource limits and private media access are enforced.
- CI validates catalog schema, provider contract, and existing AI pipeline tests.
