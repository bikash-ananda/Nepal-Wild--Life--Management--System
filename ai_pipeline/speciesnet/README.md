# Google SpeciesNet — isolated WLMS evaluation

This folder adds a reproducible, **non-production evaluation path** for Google's pretrained SpeciesNet. It does not train a model, commit model weights, change the live API, or enable automatic farmer-facing predictions.

## Why this candidate

SpeciesNet is Google's camera-trap ensemble: MegaDetector locates animals/people/vehicles and an EfficientNetV2-M classifier predicts from 2,000+ labels. Google reports training on 65M+ camera-trap images. Its published taxonomy includes rhesus monkey and northern plains gray langur. This establishes label coverage, not Nepal/Pokhara accuracy.

Official sources:
- Code and instructions: https://github.com/google/cameratrapai
- Model weights: https://www.kaggle.com/models/google/speciesnet
- SpeciesNet 4.0.3a crop model: `kaggle:google/speciesnet/pyTorch/v4.0.3a/1`
- SpeciesNet 4.0.3b whole-image model: `kaggle:google/speciesnet/pyTorch/v4.0.3b/1`

## Controlled setup

Use a disposable research VM or developer workstation first, not the production VPS. Python 3.10/3.11 is recommended by the upstream package documentation.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r ai_pipeline/speciesnet/requirements.txt
python -m speciesnet.scripts.run_model --help
```

The first inference automatically retrieves model artifacts from the upstream providers. Run only against a small, permission-cleared sample directory. Keep the cache outside the repository, for example:

```bash
export SPECIESNET_CACHE="/var/tmp/wlms-speciesnet-cache"
mkdir -p "$SPECIESNET_CACHE" /var/tmp/wlms-speciesnet-input
```

The exact cache variable is environment/runtime dependent; verify the package's actual cache location before a run and ensure no model artifacts land in this repository. Do not assume the example variable is honored by every upstream dependency.

## One-image / small-batch smoke test

```bash
python -m speciesnet.scripts.run_model \
  --folders "/path/to/approved/sample-images" \
  --predictions_json "/var/tmp/wlms-speciesnet-results.json" \
  --country NPL \
  --model "kaggle:google/speciesnet/pyTorch/v4.0.3a/1"
```

Use ISO 3166-1 alpha-3 `NPL` for Nepal. The upstream command runs its own MegaDetector plus SpeciesNet classifier. This is acceptable for an **isolated end-to-end baseline test only**. Do not place this full ensemble behind the live WLMS API because WLMS already has a SPARROW/MegaDetector first-stage detector; doing so would duplicate detection and consume unnecessary CPU/RAM.

## Production integration design (not enabled)

The intended production path is:

1. WLMS's existing SPARROW detector produces animal bounding boxes.
2. An adapter converts SPARROW boxes to the exact SpeciesNet detector JSON schema.
3. Run SpeciesNet's `--classifier_only` stage against those boxes (or use its documented classifier component directly).
4. Run SpeciesNet's `--ensemble_only` stage with classifier output and detector output, using `--country NPL`.
5. Convert the processed result through `wildlife_ai.speciesnet_adapter`.
6. Persist prediction provenance and send low-confidence, unsupported, failed, or conflicting cases to human review.

Before enabling step 2–4, verify schema compatibility against the pinned upstream release and add fixture-based tests. Never treat a missing model response as a negative vote. Never call an unverified prediction a confirmed sighting, and do not trigger deterrents or emergency calls from raw model output.

## Version and license controls

- Pin this evaluation environment to `speciesnet==4.0.3` because the existing WLMS JSON adapter targets the documented 4.0.3 output structure. Upgrade only with fixture tests and an explicit model/taxonomy version change.
- Keep the package license, model-weight terms, MegaDetector-weight terms, Kaggle terms, and third-party dependencies recorded separately. Do not assume the Python package license automatically grants rights to every downloaded artifact.
- Preserve upstream attribution and cite the SpeciesNet paper in research outputs.
- Record model ID, package version, artifact revision, taxonomy/label version, SHA-256, retrieval date, preprocessing, CPU/RAM, latency, and evaluation metrics.
- Never commit model weights, Kaggle credentials, wildlife image datasets, or sample images to Git.

## Acceptance gate

Do not connect this to the farmer-facing endpoint until all of the following are complete:
- Weight download and checksum recorded in an isolated cache.
- One-image inference succeeds and output is parsed by the existing adapter.
- Human-labelled, camera/site-separated Nepal evaluation is complete.
- Per-target-species precision/recall, confusion, abstention rate, CPU/RAM and latency are reported.
- SpeciesNet output schema is tested with the SPARROW adapter without a second detector.
- Reviewer workflow and provenance remain mandatory.

**Current status:** integration scaffold and operating instructions only. No SpeciesNet weights have been downloaded, no inference has been run, and no production service has been changed.
