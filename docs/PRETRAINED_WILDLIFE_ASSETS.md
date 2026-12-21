# Pretrained wildlife models and public dataset catalogue

This catalogue is the WLMS source of truth for reusable pretrained wildlife models and external datasets. It is deliberately metadata-first: **do not commit model weights, image archives, or bulk public datasets to Git or the VPS**. Fetch model artifacts into a controlled runtime cache only when approved; access public datasets from their host and download only a filtered subset when a permitted use case requires it.

Last reviewed: 2026-12-16

## Integration rules

1. Reuse pretrained models for inference before considering any project-specific training.
2. Keep model code, model weights, and dataset/image licenses as separate checks. A repository license does not automatically license its weights or training data.
3. Do not assume a dataset is suitable for species classification because it contains wildlife images. Check task annotations (species labels, bounding boxes, keypoints), geography, camera type, and class coverage.
4. Do not copy full datasets into this repository, PostgreSQL, or the production VPS. Store source URL, version, checksum, license, attribution, and retrieval date; keep large source files at their host.
5. Every prediction remains a model prediction, not a verified observation. Existing WLMS human-review and provenance workflow remains authoritative.
6. Do not activate alerts, deterrents, or animal-specific actions from an unvalidated model prediction.

## Pretrained model catalogue

| Asset | What it does | Availability / integration | WLMS decision |
|---|---|---|---|
| Google SpeciesNet | Camera-trap detector + species classifier ensemble; classifier covers 2,000+ labels and was trained on 65M+ geographically diverse camera-trap images. | Official code and automatic/direct weight download: https://github.com/google/cameratrapai | **Primary species-classification candidate.** Run on detector crops first; confirm exact model/weight terms and Nepal species label coverage. Do not interpret a high score as locally validated accuracy. |
| Microsoft MegaDetector V6 | Detects animal, person, and vehicle regions; it does **not** identify animal species. | https://github.com/microsoft/MegaDetector ; PyTorch-Wildlife install and weights: https://pytorch-wildlife.readthedocs.io/ | **Use as animal-region gate / image filter.** Prefer a variant with a license compatible with WLMS; model variants have different licenses. |
| DeepFaune Classifier | Species classifier for 34 classes, geographically focused on Europe. | Listed in MegaDetector model ecosystem; evaluate the model card and weight license before use. | **Not a Nepal default.** Only test if a target taxon is covered and local validation supports it. |
| TeraiNet / `TERRAI-NEP-v1` | 10-class Keras/EfficientNetV2M camera-trap species classifier for Terai tiger-conservation work. | Code/config: https://github.com/alexvmt/TeraiNet ; weights: https://huggingface.co/Addax-Data-Science/TERRAI-NEP-v1 ; MIT license. Model card's Keras load example: `keras.saving.load_model("hf://Addax-Data-Science/TERRAI-NEP-v1")`. | **Useful immediately for leopard, wild boar and elephant among its classes, but it cannot identify macaques/langurs.** See the exact class map below. Terai geography is not automatically representative of Pokhara mid-hills. |

Official SpeciesNet documentation describes its classifier as trained on 65M+ camera-trap images and the ensemble as combining MegaDetector with a species classifier. MegaDetector documentation explicitly says it detects animals/people/vehicles rather than species. These are different stages, not interchangeable models. AddaxAI's model zoo lists `IND-ADS-v1` (Central India, 40 classes, 1.1M training images), but its Hugging Face model card declares CC BY-NC 4.0; treat it as **non-commercial only unless the rights holder grants additional permission**. Do not ship it in WLMS production by default. Sources: https://docs.addaxai.com/docs/reference/model-zoo/ and https://huggingface.co/Addax-Data-Science/IND-ADS-v1.

### SpeciesNet target-taxon coverage check

The official Google camera-trap repository's published classifier label files include `rhesus monkey` (`Macaca mulatta`) and `northern plains gray langur` (`Semnopithecus entellus`) entries, as well as other macaque labels. This is a positive label-coverage result for WLMS primate targets, not proof of local accuracy or guaranteed predictions on every image. Pin the exact SpeciesNet weights and matching taxonomy/label release together; do not mix labels from a newer taxonomy with older weights. Official source: https://github.com/google/cameratrapai/tree/main/data/model_package.

### Verified TeraiNet class map (from the upstream training configuration)

The numeric mapping is fixed in the upstream `config.yaml` and `training.yaml`:

| Index | Model label | What it represents | WLMS target coverage |
|---:|---|---|---|
| 1 | `tiger` | Tiger | Supported class; local validation still required |
| 2 | `leopard` | Leopard | Supported class; local validation still required |
| 3 | `black_bear` | Asian and American black bear combined due to limited Asian black bear images | Broad proxy class; not an exact Nepal subspecies guarantee |
| 4 | `other_carnivores` | Broad group including dhole, jackals and several cat species | Group-level result only; not a reliable exact species name |
| 5 | `deer` | Deer group | Group-level result |
| 6 | `wild_boar` | Wild boar | Supported class; local validation still required |
| 7 | `buffalo` | African/Cape buffalo used as a substitute for gaur | Not a Nepal gaur identification guarantee |
| 8 | `rhino` | White rhinoceros used as a substitute for Indian rhinoceros | Not a Nepal rhino identification guarantee |
| 9 | `elephant` | Asian and African elephant combined due to limited Asian elephant images | Elephant group only; Asian elephant specificity not guaranteed |
| 10 | `bird` | Bird group | Group-level result |

**Critical gap:** the published 10 classes do not include monkey, rhesus macaque, or langur. This model therefore cannot satisfy the WLMS monkey-identification requirement. Its upstream held-out in-distribution report gives 93.5% accuracy/F1 overall, but the author notes tiger performance on a separate source was 88.5%; these are the author's benchmark results, not WLMS/Pokhara accuracy. It uses a 224px input and EfficientNetV2M (54M parameters), so CPU latency and memory must be measured before deployment. Upstream sources: https://github.com/alexvmt/TeraiNet/blob/main/README.md and https://github.com/alexvmt/TeraiNet/blob/main/training.yaml.

## Public dataset catalogue

| Dataset | Published scale / coverage | Annotation and intended task | License / access notes | WLMS relevance |
|---|---|---|---|---|
| OpenMonkeyChallenge | 111,529 annotated primate images; 26 non-human primate species; train 66,917 / validation 22,306 / test 22,306. | 17 body landmarks per image; pose estimation / primate localization benchmark, not a ready-made Pokhara species classifier. | Download portal: https://competitions.codalab.org/competitions/34342 ; read the dataset terms and source restrictions before reuse. Do not assume a permissive commercial license. | **High-priority monkey research asset**, subject to terms review. Useful for primate appearance/pose; validate macaque species and field-camera domain gap. |
| MacaquePose | Approximately 13,000 images in the research paper; download package reported as about 20 GB. | Manually annotated macaque images and landmarks; pose estimation. | https://www.pri.kyoto-u.ac.jp/datasets/macaquepose/index.html ; dataset README governs use. | Useful for macaque pose/localization experiments, but large and single-species. Do not download to production VPS. |
| WCS Camera Traps (LILA BC) | Approximately 1.4M images, about 675 species, 12 countries; roughly 375,000 bounding-box annotations across about 300,000 images. | Camera-trap species/sequence labels and COCO Camera Traps boxes. | Community Data License Agreement (permissive variant); https://lila.science/datasets/wcscameratraps | Broad camera-trap benchmark. Inspect class list for primates and exact image counts before selecting a subset. |
| Snapshot Serengeti (LILA BC) | Approximately 7.1M images from 2.65M sequences. | Camera-trap labels for African savanna wildlife. | Dataset page and license: https://lila.science/datasets | Useful general camera-trap benchmarking; geography differs substantially from Nepal. |
| Snapshot Safari 2024 Expansion (LILA BC) | 4,029,374 images; 151 categories across 15 projects. | Camera-trap species labels and location IDs. | Community Data License Agreement (permissive variant); https://lila.science/datasets/snapshot-safari-2024-expansion/ | Useful broad benchmark; check each project's geography and taxon coverage before use. |
| CamTrapAsia | 278,260 independent records of 371 vertebrate species from 239 tropical-Asia camera-trap studies, including Nepal and far-eastern India. | Standardized occurrence/camera-trap records and species traits; **not a bulk image-training dataset**. | Public data and paper: https://zenodo.org/records/10780971 ; cite the data paper. | **High relevance for Asian/Nepal species list, taxonomy, ecological context and validation planning**, not direct image training. |
| GBIF Asia camera-trap vertebrate occurrences | Dataset reports 468 species across 14 Asian countries, including Nepal. | Occurrence records; not a ready-made labeled image archive. | CC0 1.0: https://www.gbif.org/dataset/84b5b072-2832-4c72-ad17-eb90bcb0c5ac | Useful for species/taxonomy and occurrence context; not direct visual training data. |
| Jagdishpur, Kapilvastu small-mammal camera-trap records | 22 occurrence records. | Small-mammal camera-trap occurrence metadata, not a large image training set. | CC BY 4.0: https://cloud.gbif.org/asia/resource?r=cameratrap-smallmammals | Nepal-relevant reference data, but too small and not an image dataset for model training. |

## Recommended WLMS adoption order

### Phase A — obtain and evaluate ready-to-use weights (no WLMS training)
- Keep the existing private SPARROW/MegaDetector animal-region detector as the first-stage gate.
- Evaluate Google SpeciesNet as the global baseline for primates: the upstream label files contain `rhesus monkey` and `northern plains gray langur`. Treat this only as class availability, then test image predictions on WLMS samples. Evaluate `TERRAI-NEP-v1` as a Nepal-region model for leopard, wild boar and elephant; it has no monkey/macaque/langur class and must not be used to identify monkeys.
- The current API calls only SPARROW `/v1/detect`; the existing SpeciesNet JSON adapter is a Python mapping seam, not a deployed classifier endpoint. A Keras model such as `TERRAI-NEP-v1` cannot be selected by changing `WILDLIFE_AI_DETECTOR_MODEL`; it needs a separate classifier runner/API and a versioned model manifest.
- Before any model download, record artifact URL/revision, exact license, attribution, file size, SHA-256, framework/runtime and preprocessing configuration. Fetch only selected model weights into an isolated model cache; never Git-commit them or copy public datasets to PostgreSQL.
- Extract the model's authoritative class-index-to-label mapping. Compare it against: rhesus macaque, other macaques, langur, leopard, wild boar, elephant, and other WLMS priority taxa. Record exact supported/unsupported/ambiguous matches; do not infer support from broad labels.
- Run one-image smoke tests, then an approved human-labelled camera-separated test set. Measure CPU/RAM, latency, per-class precision/recall, confusion, and unknown/abstain behavior.
- Keep low-confidence, unsupported, and conflicting predictions in the existing human-review workflow.

### Phase B — use public datasets as references, not server payloads
- Add CamTrapAsia and GBIF taxonomy/occurrence references to the species catalogue with provenance.
- Review OpenMonkeyChallenge and MacaquePose terms and annotations before any subset is used.
- Inspect LILA metadata/class lists first; download only a permitted, target-species subset to temporary research storage if needed.
- Never mirror an entire multi-terabyte dataset to the VPS or commit image files to Git.

### Phase C — local adaptation only if evidence requires it
Do not schedule a new WLMS training run by default. First test pretrained models on a human-reviewed, camera-separated Pokhara holdout set. Consider fine-tuning only if documented failures show a material gap and the research lead approves the data, compute, license, and evaluation plan.

## Existing WLMS implementation status (checked against main)

- `docs/ai-engine.md` documents the private optional wildlife-ai service, the general animal detector, review records, and human verification.
- `docs/AI_PIPELINE_ZERO_COST.md` documents the existing SPARROW/MegaDetector gate and SpeciesNet candidate.
- `ai_pipeline/wildlife_ai/speciesnet_adapter.py` is the existing adapter seam (confirm its current code and tests before deployment).
- The model-independent consensus package is not itself an inference server and does not download model weights.
- `server/src/ai.js` currently calls the configured SPARROW `/v1/detect` endpoint and reports `general_animal_detection`; it does not yet call a species-classification endpoint.
- Google SpeciesNet's official label files include rhesus monkey and northern plains gray langur; exact weights and matching labels must be version-pinned and validated on WLMS photos.
- `TERRAI-NEP-v1` is a 10-class Keras/EfficientNetV2M classifier with a documented `hf://` load path and MIT license. Its upstream class map is verified: leopard, wild boar and elephant are included (with broad/substitute labels as documented), but monkeys/macaques/langurs are absent.
- `IND-ADS-v1` is listed as a 40-class Central India fine-tuned SpeciesNet model, but its published CC BY-NC 4.0 license blocks default production adoption unless WLMS's use is confirmed to comply or separate permission is obtained.
- No candidate model weights have yet been downloaded, smoke-tested, or connected to the live WLMS API. This document records research and the safe next steps; it does not claim deployment.
- Model weights are excluded from Git by design. Do not add binary weights or bulk dataset archives to this repository.

## Source references

- SpeciesNet: https://github.com/google/cameratrapai
- MegaDetector V6: https://github.com/microsoft/MegaDetector
- LILA BC catalogue: https://lila.science/datasets
- OpenMonkeyChallenge paper: https://pmc.ncbi.nlm.nih.gov/articles/PMC10414782/
- CamTrapAsia dataset: https://zenodo.org/records/10780971
- GBIF Asia camera-trap dataset: https://www.gbif.org/dataset/84b5b072-2832-4c72-ad17-eb90bcb0c5ac

Dataset counts are the publishers' reported totals, not counts independently downloaded or deduplicated by WLMS. Counts may include multiple frames from the same encounter and should not be added together.

## Nepal-first, free-use selection policy (2026-12-16)

WLMS prioritizes models relevant to Nepal and permits free public/operational use under their published licenses. "Free to download" is not enough: the model license, weights, runtime, hosted-service terms, and attribution must all be checked. Models with non-commercial restrictions or unverified terms are excluded from production by default.

### Nepal-specific ready-made candidate

| Candidate | Evidence | Limits | Decision |
|---|---|---|---|
| SPARROW Model Zoo `terai-nepal` / TeraiNet family | Microsoft SPARROW's public model catalogue lists a Nepal Terai camera-trap classifier as ONNX, MIT, hosted/published, commercial use allowed. The published model artifact is about 194.3 MB. TeraiNet upstream describes a 10-class classifier trained for Terai camera-trap imagery. | Lowland Terai focus; not a Pokhara mid-hill model. Its published class map does not include monkey/macaque/langur. The Agouti "Nepal (vertical) v1" deployment is specifically designed for downward-facing vertical cameras and covers 13 lowland Terai species; it is not a general-purpose camera model. | **First Nepal-specific model to evaluate** for supported Terai taxa and matching camera geometry. Do not use it to identify monkeys or assume suitability for Pokhara CCTV. Download only if the use case and test data match. |

Sources: https://github.com/microsoft/SPARROW-Engine/blob/main/docs/model-zoo-catalogue.md ; https://zenodo.org/records/21796876 ; https://docs.agouti.eu/using/deployments.html ; https://github.com/alexvmt/TeraiNet ; https://huggingface.co/alexvmt/TeraiNet.

### Free-use global fallback

Google SpeciesNet is Apache-2.0 in its official repository and is therefore a suitable free-use global baseline, subject to preserving license/NOTICE and checking third-party assets. It covers 2,000+ labels and its official taxonomy includes rhesus monkey and gray langur labels. It is not Nepal-trained; use it as a baseline and abstain when its predictions are uncertain. Sources: https://github.com/google/cameratrapai ; https://github.com/google/cameratrapai/blob/main/pyproject.toml.

### Explicit exclusions from production

- SpSeg: useful research candidate for rhesus macaque, langur, leopard and wild boar, but its model/tool license is CC BY-NC-SA 4.0 and explicitly prohibits commercial use. Do not install it in production unless the rights holder grants written permission. Source: https://github.com/bhlab/SpSeg.
- Any model whose weights, label map, license, provenance, or redistribution/hosted inference rights are unclear: quarantine from production pending verification.
- Small, unmaintained, one-off macaque detector repositories: do not prioritize over SpeciesNet or the existing SPARROW animal detector unless an evaluation demonstrates a measurable recall gap for macaques.

### Nepal/Pokhara validation and storage gate

1. Keep the existing SPARROW animal detector as the only first-stage animal detector unless benchmark evidence proves it misses target animals. Avoid running MegaDetector twice.
2. Evaluate only two classifier candidates initially: (a) the Nepal Terai model for its supported species/camera setup, and (b) SpeciesNet as the broad global baseline including primates. Do not download a larger zoo of models.
3. Use a small, human-labelled, permission-cleared sample set from Pokhara and, where available, other Nepal regions. Keep samples in approved temporary/object storage; do not put images or datasets in Git, PostgreSQL, or the production VPS just to benchmark.
4. Report per-species precision/recall, confusion, unknown/abstain rate, camera/site split, CPU/RAM and latency. Aggregate accuracy alone is not an acceptance criterion.
5. Only after passing the test and rights check, provision the single selected weight package in the model cache. Record version, SHA-256, source, license, attribution, labels and preprocessing. Remove temporary downloads and failed candidates.
6. Predictions remain unverified until human review. Never trigger sirens, calls or deterrents from a raw classifier result.

**Current recommendation:** start with the already available Nepal Terai ONNX model only for matching lowland/Terai camera-trap use, and SpeciesNet as the single global baseline for Pokhara monkey/macaque/langur and wider wildlife. No SpSeg deployment under its current non-commercial license. No model weight has been downloaded or deployed by this documentation update.


### Google SpeciesNet evaluation scaffold

WLMS now has an isolated evaluation setup at `ai_pipeline/speciesnet/`:
- `requirements.txt` pins `speciesnet==5.0.6`, which loads the official PyTorch `.pt` checkpoint and emits per-detection `processed_classification` values handled by `wildlife_ai.speciesnet_adapter`.
- `README.md` documents a small-batch smoke test using the official 4.0.3a crop classifier and Nepal ISO country code `NPL`.
- The upstream end-to-end command also runs MegaDetector. It is for isolated baseline evaluation only; do not run it behind the live WLMS API because SPARROW already performs animal detection.
- Production design is to pass SPARROW boxes to the documented SpeciesNet classifier-only stage and then apply the ensemble/geofencing stage. The conversion from SPARROW output to SpeciesNet's exact detector JSON schema still needs fixture tests.
- After pinning package 5.0.6, an isolated public-sample run loaded the official `.pt` checkpoint and completed with no component failures; its per-detection output classified the sample as human. This verifies runtime/output compatibility, not wildlife accuracy. The rebuilt non-root worker passed its image import check and verified eight cached artifacts. On 2026-12-21 it processed 18 production photo jobs: one returned an unverified `domestic dog` identification and 17 required expert review. Most review outcomes did not contain a species-level ensemble identification. This is production execution evidence only, not Nepal field-accuracy evidence. Placeholder common names such as `no cv result` are now sanitized at API boundaries; only a complete genus/species lineage may be used as a scientific-name fallback.

Official upstream usage and component separation: https://github.com/google/cameratrapai ; pinned package instructions: https://pypi.org/project/speciesnet/5.0.6/.
