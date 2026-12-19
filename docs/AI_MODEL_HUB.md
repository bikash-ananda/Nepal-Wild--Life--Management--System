# WLMS AI model hub

## Current provider inventory

| Provider/path | Intended capability | Current status |
|---|---|---|
| Configured private detector (SPARROW/MegaDetector-compatible service) | General animal/person/vehicle detection | Optional server-side service. server/src/ai.js returns general_animal_detection and verification=unverified. It is not a monkey/species classifier. |
| SpeciesNet v4 worker | Species-level candidate for photo reports | Worker and conservative evaluation policy are in main; Compose places it behind an optional speciesnet profile. CI validates commands, leases and policy only. Model weights, license/integrity at deployed runtime, CPU budget, real inference and Nepal performance were not verified. |
| YOLO26 | Optional detector provider | Open PR #17 only, not current-main evidence. No weights or production activation. |
| CLIP/SigLIP, BirdNET, Perch, external registries | Candidate research providers | Not shown as active providers in current main. Audio AI conflicts with the image-only pilot scope and remains off. |

## Provenance and safety

The live detector returns transient detections, candidate count, model ID and unverified state; it does not persist a confirmed observation. The public photo workflow creates a durable wildlife_ai_jobs record and a verification sample. The optional worker preserves model result/version and routes non-species, weak, ambiguous or failed predictions to expert review through a conservative policy. A threshold policy is not an accuracy result.

Keep object detection and species identification separate. Preserve raw candidate, model/version, confidence, input media reference, capture/site/time, processing state and reviewer correction. A reviewer correction must be additive and auditable. Do not turn AI output into a confirmed species, conflict event or public warning.

## Missing Model Hub operations

No measured Nepal-relevant precision/recall, false-positive/negative rate, animal-count accuracy, confidence calibration, night-image result or latency report is evidenced. Model weights/versions are not demonstrated as production managed with signed activation/rollback and persisted benchmark records. No autonomous training or model replacement is enabled.

## Acceptance before activation

1. Review model licence, exact version, weights source and checksum.
2. Measure CPU/RAM/storage/network impact on the intended host before enabling an optional worker.
3. Use a documented, rights-cleared dataset split by site, camera and encounter/date; include night/blur/partial/multiple animals.
4. Report sample counts, per-species metrics, uncertainty, latency and failure rates.
5. Keep results unverified until an authorized expert decides.
6. Test unavailable model, timeout, duplicate job, expired lease, malformed image and worker restart.
7. Keep private farmer/camera images out of public datasets and external APIs unless separate informed approval and data-sharing review exists.
