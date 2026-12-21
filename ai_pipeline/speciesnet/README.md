# WLMS SpeciesNet worker

This is a local, CPU-only SpeciesNet worker for the existing WLMS photo queue. It makes no paid inference calls and does not download model files at runtime. The Compose profile is opt-in and the model cache is mounted read-only.

## What is connected

- Mobile photo capture already persists a `wildlife_ai_jobs` row. The worker claims small batches, runs the pinned SpeciesNet ensemble, and stores model output, per-animal boxes, taxonomy, confidence, package/model version, verified artifact SHA-256 values, and review state on that durable job.
- New photos are processed automatically while the worker is running. Jobs stay queued while it is stopped.
- The worker role has no access to `app_records`, user accounts, camera credentials, notification contacts, or human-review rows. The API enriches authorized `VerificationSample` responses with the linked job result.
- Predictions stay **unverified**. A SpeciesNet score is an AI score, not a Nepal-specific accuracy claim. Human review remains the source of a confirmed observation.
- The worker fails closed unless its local model manifest matches the pinned model and package and every listed artifact matches its SHA-256.
- Placeholder labels such as `blank` and `no cv result` are not species names. If a complete genus/species lineage is present, WLMS can display the scientific binomial; otherwise it requires human review.

The worker is not enabled by default. Do not start it until an operator has provisioned an offline cache, a separate PostgreSQL worker credential, and completed the isolated smoke test below. A public upstream sample ran with package 5.0.6 and returned one per-detection classification without component failures; the sample was classified as human, so this confirms runtime/output compatibility only and is not wildlife-accuracy evidence. No WLMS farmer photo has been processed. The worker image also checks at build time that its module imports as the non-root runtime user.

## Pinned runtime

- Package: `speciesnet==5.0.6`
- Model: `kaggle:google/speciesnet/pyTorch/v4.0.3a/1`
- Country hint: `NPL`
- CPU only, bounded two-photo worker batches, maximum eight job claims per worker invocation.

The pinned Kaggle classifier is a PyTorch `.pt` checkpoint. Package 4.0.3
attempted to load it as a Keras/HDF5 model; package 5.0.6 loads it with PyTorch.
Keep the package and model cache manifest versions aligned.

Model package license, model-weight terms, MegaDetector terms, upstream attribution, model revision, and downloaded artifact hashes must be reviewed and recorded separately. Do not commit weights, credentials, wildlife media, or manifest files.

## Isolated first-image test

Use an approved, privacy-cleared image on a disposable research workstation or VM. Do not use the live WLMS API for this test. Install the pinned requirements in an isolated Python 3.10/3.11 environment and let upstream fetch model files only into a controlled, non-repository cache. Do not run this step if the model terms or cache location are unclear.

Run one input and inspect the saved output:

```bash
python -m speciesnet.scripts.run_model \
  --filepaths /path/to/approved-one-image.jpg \
  --predictions_json /var/tmp/wlms-speciesnet-smoke.json \
  --country NPL \
  --model 'kaggle:google/speciesnet/pyTorch/v4.0.3a/1' \
  --bypass_prompts --noprogress_bars
```

Check that the result includes a SpeciesNet ensemble prediction, model version, and expected detector/classification components. A failed or incomplete result must go to expert review. This test proves only that the model runs and its output can be parsed; it does not prove species accuracy in Pokhara or Nepal.

## Prepare an offline cache

Copy only the tested runtime files into an operator-controlled cache directory mounted at `/model-cache`. Create `/model-cache/wlms-model-manifest.json` with the installed package version, exact model ID, and SHA-256 for every model artifact required by that release:

```json
{
  "model_id": "kaggle:google/speciesnet/pyTorch/v4.0.3a/1",
  "package_version": "5.0.6",
  "artifacts": [
    {"path": "relative/path/to/model-artifact", "sha256": "64-character-lowercase-sha256"}
  ]
}
```

The example path and hash are placeholders, not valid model evidence. Use the paths and hashes of the actual tested cache. Keep the cache read-only for the worker.

After `server/schema.sql` has run, provision the restricted worker role as the database owner. Supply `SPECIESNET_DB_PASSWORD` through the existing secret-management process when running `server/sql/speciesnet-worker-role-provisioning.sql`; do not put the password in the repository or shell history. The role is limited to media file references and queue operations and cannot read capture JSON or exact coordinates.

## Staged WLMS rollout

Do this only after the isolated one-image test and cache hash verification:

1. Run the worker's `--verify-model-cache` check. It must pass before jobs are claimed.
2. Start the opt-in `speciesnet` Compose profile with the dedicated worker role and approved read-only cache.
3. Let it process the existing queued jobs. The worker claims up to two images at a time, retries bounded failures, and leaves final identification to a human.
4. Use `--reconcile --limit 17 --dry-run` to count old, eligible capture records without printing image contents, names, or locations. Only after reviewing the count should an operator run reconciliation without `--dry-run`; it inserts missing jobs idempotently.
5. New uploads continue entering the existing queue and are handled automatically while the worker is healthy.
6. Check `wildlife_ai_jobs` status, model version and failures, and have authorized reviewers compare each output with the original photo. Preserve the original AI result when a reviewer corrects it.

The reconciler accepts only pending `VerificationSample` rows from approved capture sources with a linked `image/*` media asset and an existing observation. It returns counts only; it does not export reports, farmer details, or geographic coordinates to the worker.

Do not use an unreviewed model output for emergency calls, farmer alerts, or deterrent-device control. Keep low-confidence, missing, rolled-up, mixed-species, or failed predictions in the reviewer queue.

## Validation and known limits

- Automated tests cover output policy, multiple animal results, bounding-box validation, worker leases/batching, cache integrity, scoped database behavior, and API/agent result states.
- On 2026-12-21, the verified worker processed 18 production photo jobs from the WLMS queue. One returned a `domestic dog` AI label marked unverified; 17 required human review. The review reasons included missing species-level ensemble output, mixed species, and non-species roll-ups. This confirms production execution only; it does not establish Nepal species accuracy.
- Measure target-species precision/recall, abstention, night-image behavior, CPU/RAM, and latency against a human-labelled, camera/site-separated Nepal dataset before treating the model as suitable for operational warning.
