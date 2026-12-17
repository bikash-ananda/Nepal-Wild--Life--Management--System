# WLMS AI model resource benchmark and orchestration contract

Status: implementation contract and testable admission-policy foundation. No host
benchmark has been run from GitHub, no model weights are downloaded here, and this
document does not authorize production activation.

## Goals

- Keep the existing SPARROW animal detector as the first-stage detection service.
- Run SpeciesNet as a classifier on SPARROW-provided animal crops/boxes; do not
  run a second MegaDetector in the production photo path.
- Make every model optional and lazily available through a registry.
- Prevent model loading when measured peak memory plus a safety margin does not fit.
- Keep one heavy CPU inference active per 8 GiB host until real measurements justify
  a higher concurrency value.
- Preserve model/version/checksum provenance and route uncertain predictions to
  human review. A model score is not field accuracy.

## Repository components

| Component | Responsibility | Current status |
|---|---|---|
| `wildlife_ai.providers` | Model-independent provider protocols | Present on main |
| `model_registry` | Metadata-only catalog, provenance and fail-closed eligibility gates | Added on this review branch |
| `sparrow_adapter` | Normalize existing detector output | Present on main |
| `speciesnet_adapter` | Normalize SpeciesNet v4 processed detections | Present on main |
| `consensus` | Conservative spatial multi-model decision | Present on main |
| `resource_policy` | Memory admission and single-heavy-model lease | Added on this review branch |
| SpeciesNet durable worker | Consume photo jobs and persist unverified results | Review branch only; staging gate required |
| Host benchmark runner | Measure RSS, load time, latency and throughput on target host | Must run on an authorized host |
| Production orchestrator integration | Queue, worker lifecycle, model registry and API wiring | Not activated |

## Benchmark protocol

Use a separate staging host or a developer workstation with the same CPU architecture
and container limits as the intended deployment. Do not run stress tests on production.

For each model/version and each supported image size, record:

1. Model artifact ID, immutable revision, SHA-256, code/package version and license.
2. Cold model load time and warm-up time separately.
3. Process RSS before load, after load, and peak during inference. Include native
   framework memory; Python `tracemalloc` alone is not sufficient.
4. CPU utilization, wall-clock latency (p50/p95), throughput and failure rate.
5. GPU/VRAM only when a supported GPU is actually present.
6. Precision, recall, confusion matrix and abstention rate against human-labelled
   images split by camera/site/encounter. Never split near-duplicate frames randomly
   across train and test.
7. Run the same image set with one model at a time, then with the intended pipeline.
   Record queue delay separately from inference latency.

A 489 MB weight file does not imply 489 MB runtime RAM. Framework runtime, tensors,
image decode, crops, thread pools and concurrent requests all add memory overhead.
Use measured peak RSS plus a 25% initial safety margin; adjust only with repeatable
evidence. Keep at least the explicitly configured system reserve available for
PostgreSQL, API, camera relay and the operating system.

## Initial 8 GiB policy

The initial policy is intentionally conservative:

- Reserve system memory based on live host measurements; do not hard-code the
  illustrative 2 GiB reserve as a fact about the current host.
- Admit a model only when its benchmark-derived peak RSS multiplied by 1.25 fits
  in available memory above the reserve.
- Permit one heavy CPU model inference at a time.
- If memory is insufficient or another lease is active, leave the job queued;
  do not kill PostgreSQL/API processes or use swap as an inference strategy.
- Unload/recycle the dedicated model worker after the configured idle period or
  memory-pressure signal. Confirm process exit and RSS release before loading a
  different heavy model.
- Unknown/unmeasured model memory means not eligible for automatic loading.

`resource_policy.py` implements only the deterministic admission and lease rules.
It deliberately does not read host metrics, download weights, load models, or provide
a distributed lock. The production worker must obtain a fresh memory snapshot and
must enforce the lease across all worker processes (for example with a single worker
supervisor or a database-backed lease). A process-local Python lock is not a
cross-container or cross-host lock.

## Intended photo orchestration

1. Validate upload, consent, checksum, capture metadata and idempotency key.
2. Persist a durable AI job; return a job ID without holding the HTTP request open.
3. Run SPARROW detector and preserve its model/version and bounding boxes.
4. If no animal box exists, store the detector result as an unverified model result;
   do not invent a species-negative vote from an unavailable classifier.
5. If animal boxes exist, check resource admission, then run SpeciesNet classifier
   on those boxes with the Nepal `NPL` geofence and pinned compatible taxonomy.
6. Normalize output through `speciesnet_adapter`; reject failed, roll-up,
   non-species-level, unsupported or ambiguous predictions for automatic display.
7. Store model provenance and unverified AI result. Keep farmer report, model
   prediction and expert-confirmed observation as distinct record types/states.
8. Notify only through a separately configured and consented channel. Do not
   trigger sirens, deterrents, emergency calls or confirmed alerts from raw AI output.
9. Retain the job result and evidence according to the approved photo lifecycle and
   retention policy; avoid copying model weights or field media into Git.

## Acceptance gates before production

- [ ] Host CPU/RAM/GPU and container limits recorded on the target environment.
- [ ] Every selected model has a license/provenance record and pinned checksum.
- [ ] SPARROW-to-SpeciesNet classifier-only input schema verified with fixtures.
- [ ] Cold/warm latency, peak RSS and sustained-run memory stability measured.
- [ ] Queue retry, stale lease, duplicate job and worker crash tests pass.
- [ ] PostgreSQL/API/camera services remain within their reserved resource budgets.
- [ ] Human-review path and prediction provenance verified end-to-end.
- [ ] One-photo staging test passes before any production profile is enabled.

## Explicit non-goals

This change does not enable the `ai` or `speciesnet` Compose profile, change the
production database, run model inference, download weights, increase memory limits,
or claim a benchmark result. Those steps require a reachable, authorized staging
host and an approved sample set.
