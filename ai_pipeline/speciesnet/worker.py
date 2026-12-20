"""Durable, CPU-only SpeciesNet worker on the private WLMS backend network."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import tempfile
import time
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row

from policy import evaluate_prediction

MODEL = os.getenv("SPECIESNET_MODEL", "kaggle:google/speciesnet/pyTorch/v4.0.3a/1")
MEDIA_ROOT = Path(os.getenv("MEDIA_ROOT", "/data/media")).resolve()
POLL_SECONDS = max(2, int(os.getenv("SPECIESNET_POLL_SECONDS", "5")))
MAX_ATTEMPTS = max(1, min(5, int(os.getenv("SPECIESNET_MAX_ATTEMPTS", "3"))))
TIMEOUT_SECONDS = max(120, int(os.getenv("SPECIESNET_TIMEOUT_SECONDS", "900")))
BATCH_SIZE = max(1, min(8, int(os.getenv("SPECIESNET_BATCH_SIZE", "4"))))
CACHE_ROOT = Path(os.getenv("SPECIESNET_CACHE_ROOT", "/model-cache")).resolve()
CACHE_MANIFEST = Path(os.getenv(
    "SPECIESNET_CACHE_MANIFEST", "/model-cache/wlms-model-manifest.json",
)).resolve()
MODEL_CACHE_INFO: dict[str, Any] | None = None


def validate_database_settings() -> None:
    user = os.getenv("PGUSER", "")
    password = os.getenv("PGPASSWORD", "")
    app_user = os.getenv("SPECIESNET_APP_DB_USER", "")
    if not user or not password:
        raise RuntimeError("speciesnet_worker_database_credentials_missing")
    if app_user and user == app_user:
        raise RuntimeError("speciesnet_worker_must_not_use_application_database_role")


def connect():
    validate_database_settings()
    return psycopg.connect(
        host=os.getenv("PGHOST", "db"),
        port=int(os.getenv("PGPORT", "5432")),
        dbname=os.environ["PGDATABASE"],
        user=os.environ["PGUSER"],
        password=os.environ["PGPASSWORD"],
        connect_timeout=10,
        row_factory=dict_row,
    )


def speciesnet_package_version() -> str:
    try:
        return version("speciesnet")
    except PackageNotFoundError:
        return "unknown"


def verify_model_cache(manifest_path: Path = CACHE_MANIFEST) -> dict[str, Any]:
    """Fail closed unless an operator-provisioned, checksum-verified cache is mounted."""
    manifest = manifest_path.resolve()
    if CACHE_ROOT not in manifest.parents or not manifest.is_file():
        raise RuntimeError("speciesnet_model_cache_manifest_missing")
    try:
        payload = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError("speciesnet_model_cache_manifest_invalid") from error
    if not isinstance(payload, dict) or payload.get("model_id") != MODEL:
        raise RuntimeError("speciesnet_model_cache_model_mismatch")
    if payload.get("package_version") != speciesnet_package_version():
        raise RuntimeError("speciesnet_model_cache_package_mismatch")
    artifacts = payload.get("artifacts")
    if not isinstance(artifacts, list) or not artifacts:
        raise RuntimeError("speciesnet_model_cache_artifacts_missing")
    verified_artifacts: list[dict[str, str]] = []
    for artifact in artifacts:
        if not isinstance(artifact, dict):
            raise RuntimeError("speciesnet_model_cache_manifest_invalid")
        relative = artifact.get("path")
        expected = artifact.get("sha256")
        if not isinstance(relative, str) or not isinstance(expected, str) or len(expected) != 64:
            raise RuntimeError("speciesnet_model_cache_manifest_invalid")
        path = (CACHE_ROOT / relative).resolve()
        if CACHE_ROOT not in path.parents or not path.is_file():
            raise RuntimeError("speciesnet_model_cache_artifact_missing")
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest().lower() != expected.lower():
            raise RuntimeError("speciesnet_model_cache_checksum_mismatch")
        verified_artifacts.append({"path": relative, "sha256": digest.hexdigest().lower()})
    return {
        "model_id": MODEL,
        "package_version": speciesnet_package_version(),
        "artifacts_verified": len(verified_artifacts),
        "artifacts": verified_artifacts,
    }


def reconcile_jobs(conn, limit: int, apply: bool = False) -> int:
    """Count or idempotently enqueue old, unqueued mobile captures without returning PII."""
    safe_limit = max(1, min(1000, int(limit)))
    with conn.transaction():
        row = conn.execute(
            "SELECT public.wlms_reconcile_speciesnet_jobs(%s, %s) AS affected",
            (safe_limit, apply),
        ).fetchone()
        return int(row["affected"] if row else 0)


def recover_exhausted_jobs(conn) -> int:
    """Move expired jobs that exhausted retries to expert review instead of leaving them stuck."""
    with conn.transaction():
        rows = conn.execute(
            """UPDATE wildlife_ai_jobs
               SET status = 'expert_review_required',
                   result = %s::jsonb,
                   locked_until = NULL,
                   last_error_code = 'worker_lease_expired_after_max_attempts',
                   updated_at = now()
               WHERE status = 'running'
                 AND locked_until < now()
                 AND attempt_count >= %s
               RETURNING id""",
            (json.dumps({
                "status": "expert_review_required",
                "identification": None,
                "confidence": None,
                "confidence_percent": None,
                "requires_expert_review": True,
                "reason": "worker_lease_expired_after_max_attempts",
                "verified": False,
                "final_identification": False,
            }), MAX_ATTEMPTS),
        ).fetchall()
        return len(rows)


def claim_jobs(conn, batch_size: int = BATCH_SIZE) -> list[dict[str, Any]]:
    """Claim a small batch atomically so one model process can serve several images."""
    safe_batch_size = max(1, min(8, int(batch_size)))
    with conn.transaction():
        return conn.execute(
            """WITH picked AS (
                 SELECT id FROM wildlife_ai_jobs
                 WHERE attempt_count < %s
                   AND ((status = 'queued' AND available_at <= now())
                     OR (status = 'running' AND locked_until < now()))
                 ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT %s
               )
               UPDATE wildlife_ai_jobs j
               SET status = 'running', attempt_count = attempt_count + 1,
                   locked_until = now() + interval '20 minutes', updated_at = now()
               FROM picked WHERE j.id = picked.id
               RETURNING j.id, j.capture_id, j.media_asset_id, j.status,
                         j.attempt_count, j.available_at, j.locked_until""",
            (MAX_ATTEMPTS, safe_batch_size),
        ).fetchall()


def media_path(conn, media_id: str) -> Path:
    row = conn.execute("SELECT storage_key FROM media_assets WHERE id = %s", (media_id,)).fetchone()
    if not row:
        raise RuntimeError("media_asset_missing")
    path = (MEDIA_ROOT / Path(row["storage_key"]).name).resolve()
    if path.parent != MEDIA_ROOT or not path.is_file():
        raise RuntimeError("media_file_missing")
    return path


def build_speciesnet_command(image_paths: Path | list[Path], output_path: Path) -> list[str]:
    """Build the pinned SpeciesNet CLI invocation for one bounded image batch."""
    paths = image_paths if isinstance(image_paths, list) else [image_paths]
    if not paths:
        raise ValueError("at least one image path is required")
    return [
        "python", "-m", "speciesnet.scripts.run_model",
        "--filepaths", *(str(path) for path in paths),
        "--predictions_json", str(output_path),
        "--model", MODEL, "--country", "NPL", "--batch_size", "1",
        "--run_mode", "multi_thread", "--bypass_prompts", "--noprogress_bars",
    ]


def run_speciesnet(image_paths: list[Path]) -> dict[str, dict[str, Any]]:
    """Run one CLI process for a batch and map every prediction back to its image."""
    if not image_paths:
        return {}
    with tempfile.TemporaryDirectory(prefix="wlms-speciesnet-") as tmp:
        output = Path(tmp) / "predictions.json"
        env = os.environ.copy()
        env.update({"CUDA_VISIBLE_DEVICES": "", "OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2"})
        command = build_speciesnet_command(image_paths, output)
        completed = subprocess.run(
            command, check=False, capture_output=True, text=True,
            timeout=TIMEOUT_SECONDS, env=env,
        )
        if completed.returncode != 0 or not output.is_file():
            raise RuntimeError("speciesnet_inference_failed")
        payload = json.loads(output.read_text(encoding="utf-8"))
        predictions = payload.get("predictions") if isinstance(payload, dict) else None
        if not isinstance(predictions, list):
            raise RuntimeError("speciesnet_output_invalid")

        requested = {str(path.resolve()) for path in image_paths}
        by_path: dict[str, dict[str, Any]] = {}
        for prediction in predictions:
            if not isinstance(prediction, dict) or not isinstance(prediction.get("filepath"), str):
                raise RuntimeError("speciesnet_output_invalid")
            prediction_path = str(Path(prediction["filepath"]).resolve())
            if prediction_path not in requested or prediction_path in by_path:
                raise RuntimeError("speciesnet_output_invalid")
            by_path[prediction_path] = prediction
        return by_path


def owns_active_lease(current: dict[str, Any] | None, job: dict[str, Any]) -> bool:
    """Reject late workers after their lease expires or another attempt takes ownership."""
    return bool(
        current
        and current.get("status") == "running"
        and current.get("attempt_count") == job.get("attempt_count")
        and current.get("lease_valid") is True
    )


def complete_job(conn, job: dict[str, Any], prediction: dict[str, Any]):
    model_version = str(prediction.get("model_version") or "unknown")[:120]
    result = evaluate_prediction(prediction)
    package_version = speciesnet_package_version()
    result.update({
        "model_id": MODEL[:160],
        "model_version": model_version,
        "model_package_version": package_version,
        "model_artifacts": list((MODEL_CACHE_INFO or {}).get("artifacts", [])),
        "taxonomy_release": os.getenv("SPECIESNET_TAXONOMY_RELEASE", "") or None,
        "geofence_country": "NPL",
        "verified": False,
        "final_identification": False,
    })
    with conn.transaction():
        current = conn.execute(
            """SELECT status, attempt_count, locked_until > now() AS lease_valid
               FROM wildlife_ai_jobs WHERE id = %s FOR UPDATE""",
            (job["id"],),
        ).fetchone()
        if not owns_active_lease(current, job):
            return False
        conn.execute(
            """UPDATE wildlife_ai_jobs SET status = %s, result = %s::jsonb,
               model_version = %s, locked_until = NULL, last_error_code = NULL, updated_at = now()
               WHERE id = %s AND status = 'running' AND attempt_count = %s""",
            (result["status"], json.dumps(result), model_version, job["id"], job["attempt_count"]),
        )
    return True


def fail_job(conn, job: dict[str, Any], code: str):
    with conn.transaction():
        current = conn.execute(
            """SELECT status, attempt_count, locked_until > now() AS lease_valid
               FROM wildlife_ai_jobs WHERE id = %s FOR UPDATE""",
            (job["id"],),
        ).fetchone()
        if not owns_active_lease(current, job):
            return False
        if job["attempt_count"] >= MAX_ATTEMPTS:
            result = {
                "status": "expert_review_required", "identification": None,
                "confidence": None, "confidence_percent": None,
                "animal_count": None, "detections": [],
                "requires_expert_review": True, "reason": "inference_unavailable",
                "verified": False, "final_identification": False,
            }
            conn.execute(
                """UPDATE wildlife_ai_jobs SET status = 'expert_review_required',
                   result = %s::jsonb, locked_until = NULL, last_error_code = %s, updated_at = now()
                   WHERE id = %s AND status = 'running' AND attempt_count = %s""",
                (json.dumps(result), code, job["id"], job["attempt_count"]),
            )
        else:
            conn.execute(
                """UPDATE wildlife_ai_jobs SET status = 'queued',
                   available_at = now() + interval '30 seconds', locked_until = NULL,
                   last_error_code = %s, updated_at = now()
                   WHERE id = %s AND status = 'running' AND attempt_count = %s""",
                (code, job["id"], job["attempt_count"]),
            )
    return True


def process_batch(conn, jobs: list[dict[str, Any]]) -> None:
    paths: dict[str, Path] = {}
    for job in jobs:
        try:
            paths[str(job["id"])] = media_path(conn, str(job["media_asset_id"]))
        except Exception as error:
            code = str(error) if str(error) in {"media_asset_missing", "media_file_missing"} else "worker_error"
            fail_job(conn, job, code)

    active_jobs = [job for job in jobs if str(job["id"]) in paths]
    if not active_jobs:
        return
    try:
        predictions = run_speciesnet([paths[str(job["id"])] for job in active_jobs])
    except subprocess.TimeoutExpired:
        for job in active_jobs:
            fail_job(conn, job, "inference_timeout")
        return
    except Exception as error:
        code = str(error) if str(error) in {"speciesnet_inference_failed", "speciesnet_output_invalid"} else "worker_error"
        for job in active_jobs:
            fail_job(conn, job, code)
        print(f"SpeciesNet batch moved to retry/review ({code}).", flush=True)
        return

    for job in active_jobs:
        prediction = predictions.get(str(paths[str(job["id"])].resolve()))
        if prediction is None:
            fail_job(conn, job, "speciesnet_output_invalid")
            continue
        if complete_job(conn, job, prediction):
            print(f"Processed capture {job['capture_id']} with {prediction.get('model_version', 'unknown')}.", flush=True)


def run_reconcile_command(args: argparse.Namespace) -> int:
    with connect() as conn:
        count = reconcile_jobs(conn, args.limit, apply=not args.dry_run)
    action = "eligible" if args.dry_run else "queued"
    print(f"SpeciesNet reconciliation: {count} capture(s) {action}; no image contents or locations were printed.")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Private, CPU-only WLMS SpeciesNet queue worker")
    parser.add_argument("--reconcile", action="store_true", help="reconcile pending capture records with no AI job")
    parser.add_argument("--limit", type=int, default=17, help="maximum reconciliation candidates (1–1000)")
    parser.add_argument("--dry-run", action="store_true", help="count candidates without inserting jobs")
    parser.add_argument("--verify-model-cache", action="store_true", help="verify the offline model manifest and hashes")
    args = parser.parse_args()
    if args.verify_model_cache:
        print(json.dumps(verify_model_cache(), sort_keys=True))
        return
    if args.reconcile:
        run_reconcile_command(args)
        return

    global MODEL_CACHE_INFO
    MODEL_CACHE_INFO = verify_model_cache()
    validate_database_settings()
    print("WLMS SpeciesNet worker starting (CPU-only, Nepal geofence, bounded batches).", flush=True)
    while True:
        try:
            with connect() as conn:
                recover_exhausted_jobs(conn)
                jobs = claim_jobs(conn)
                if not jobs:
                    time.sleep(POLL_SECONDS)
                    continue
                process_batch(conn, jobs)
        except Exception as error:
            print(f"Worker database loop unavailable ({type(error).__name__}).", flush=True)
            time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
