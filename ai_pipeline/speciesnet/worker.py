"""Durable, CPU-only SpeciesNet worker on the private WLMS backend network."""
from __future__ import annotations
import json
import os
import subprocess
import tempfile
import time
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

def connect():
    return psycopg.connect(
        host=os.getenv("PGHOST", "db"), port=int(os.getenv("PGPORT", "5432")),
        dbname=os.environ["PGDATABASE"], user=os.environ["PGUSER"],
        password=os.environ["PGPASSWORD"], connect_timeout=10, row_factory=dict_row,
    )

def recover_exhausted_jobs(conn) -> int:
    """Move expired jobs that exhausted retries to expert review instead of leaving them stuck."""
    with conn.transaction():
        exhausted = conn.execute(
            """UPDATE wildlife_ai_jobs
               SET status = 'expert_review_required',
                   result = %s::jsonb,
                   locked_until = NULL,
                   last_error_code = 'worker_lease_expired_after_max_attempts',
                   updated_at = now()
               WHERE status = 'running'
                 AND locked_until < now()
                 AND attempt_count >= %s
               RETURNING observation_id, verification_sample_id""",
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
        ai_fields = {
            "ai_prediction": None,
            "ai_confidence": None,
            "ai_status": "expert_review_required",
            "ai_requires_expert_review": True,
        }
        for job in exhausted:
            for entity, record_id in (
                ("VerificationSample", job["verification_sample_id"]),
                ("WildlifeObservation", job["observation_id"]),
            ):
                conn.execute(
                    """UPDATE app_records SET data = data || %s::jsonb, updated_at = now()
                       WHERE entity = %s AND id = %s""",
                    (json.dumps(ai_fields), entity, record_id),
                )
        return len(exhausted)

def claim_job(conn):
    with conn.transaction():
        return conn.execute(
            """WITH picked AS (
                 SELECT id FROM wildlife_ai_jobs
                 WHERE attempt_count < %s
                   AND ((status = 'queued' AND available_at <= now())
                     OR (status = 'running' AND locked_until < now()))
                 ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1
               )
               UPDATE wildlife_ai_jobs j
               SET status = 'running', attempt_count = attempt_count + 1,
                   locked_until = now() + interval '20 minutes', updated_at = now()
               FROM picked WHERE j.id = picked.id RETURNING j.*""",
            (MAX_ATTEMPTS,),
        ).fetchone()

def media_path(conn, media_id: str) -> Path:
    row = conn.execute("SELECT storage_key FROM media_assets WHERE id = %s", (media_id,)).fetchone()
    if not row:
        raise RuntimeError("media_asset_missing")
    path = (MEDIA_ROOT / Path(row["storage_key"]).name).resolve()
    if path.parent != MEDIA_ROOT or not path.is_file():
        raise RuntimeError("media_file_missing")
    return path

def build_speciesnet_command(image_path: Path, output_path: Path) -> list[str]:
    """Build the documented SpeciesNet 4.0.3 full-ensemble CLI invocation."""
    return [
        "python", "-m", "speciesnet.scripts.run_model",
        "--filepaths", str(image_path), "--predictions_json", str(output_path),
        "--model", MODEL, "--country", "NPL", "--batch_size", "1",
        "--run_mode", "multi_thread", "--bypass_prompts", "--noprogress_bars",
    ]


def run_speciesnet(image_path: Path) -> dict[str, Any]:
    with tempfile.TemporaryDirectory(prefix="wlms-speciesnet-") as tmp:
        output = Path(tmp) / "predictions.json"
        env = os.environ.copy()
        env.update({"CUDA_VISIBLE_DEVICES": "", "OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2"})
        command = build_speciesnet_command(image_path, output)
        completed = subprocess.run(command, check=False, capture_output=True, text=True,
                                   timeout=TIMEOUT_SECONDS, env=env)
        if completed.returncode != 0 or not output.is_file():
            raise RuntimeError("speciesnet_inference_failed")
        payload = json.loads(output.read_text(encoding="utf-8"))
        predictions = payload.get("predictions") if isinstance(payload, dict) else None
        if not isinstance(predictions, list) or len(predictions) != 1:
            raise RuntimeError("speciesnet_output_invalid")
        return predictions[0]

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
    result.update({
        "model_version": model_version,
        "model_artifact_sha256_expected": {
            "speciesnet": os.getenv("SPECIESNET_CLASSIFIER_SHA256", ""),
            "megadetector": os.getenv("SPECIESNET_DETECTOR_SHA256", ""),
        },
        "taxonomy_release": os.getenv("SPECIESNET_TAXONOMY_RELEASE", ""),
        "verified": False, "final_identification": False,
    })
    with conn.transaction():
        current = conn.execute(
            """SELECT status, attempt_count, locked_until > now() AS lease_valid
               FROM wildlife_ai_jobs WHERE id = %s FOR UPDATE""",
            (job["id"],),
        ).fetchone()
        if not owns_active_lease(current, job):
            return
        conn.execute(
            """UPDATE wildlife_ai_jobs SET status = %s, result = %s::jsonb,
               model_version = %s, locked_until = NULL, last_error_code = NULL, updated_at = now()
               WHERE id = %s AND status = 'running' AND attempt_count = %s""",
            (result["status"], json.dumps(result), model_version, job["id"], job["attempt_count"]),
        )
        ai_fields = {
            "ai_prediction": result.get("identification"),
            "ai_confidence": result.get("confidence"),
            "ai_model_version": model_version,
            "ai_status": result["status"],
            "ai_requires_expert_review": result.get("requires_expert_review", True),
        }
        for entity, record_id in (
            ("VerificationSample", job["verification_sample_id"]),
            ("WildlifeObservation", job["observation_id"]),
        ):
            conn.execute(
                """UPDATE app_records SET data = data || %s::jsonb, updated_at = now()
                   WHERE entity = %s AND id = %s""",
                (json.dumps(ai_fields), entity, record_id),
            )

def fail_job(conn, job: dict[str, Any], code: str):
    with conn.transaction():
        current = conn.execute(
            """SELECT status, attempt_count, locked_until > now() AS lease_valid
               FROM wildlife_ai_jobs WHERE id = %s FOR UPDATE""",
            (job["id"],),
        ).fetchone()
        if not owns_active_lease(current, job):
            return
        if job["attempt_count"] >= MAX_ATTEMPTS:
            result = {
                "status": "expert_review_required", "identification": None,
                "confidence": None, "confidence_percent": None,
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

def main():
    print("WLMS SpeciesNet worker starting (CPU-only, Nepal geofence).", flush=True)
    while True:
        try:
            with connect() as conn:
                recover_exhausted_jobs(conn)
                job = claim_job(conn)
                if not job:
                    time.sleep(POLL_SECONDS)
                    continue
                try:
                    prediction = run_speciesnet(media_path(conn, str(job["media_asset_id"])))
                    complete_job(conn, job, prediction)
                    print(f"Processed capture {job['capture_id']} with {prediction.get('model_version', 'unknown')}.", flush=True)
                except subprocess.TimeoutExpired:
                    fail_job(conn, job, "inference_timeout")
                except Exception as error:
                    allowed = {"media_asset_missing", "media_file_missing",
                               "speciesnet_inference_failed", "speciesnet_output_invalid"}
                    code = str(error) if str(error) in allowed else "worker_error"
                    fail_job(conn, job, code)
                    print(f"Capture {job['capture_id']} moved to retry/review ({code}).", flush=True)
        except Exception as error:
            print(f"Worker database loop unavailable ({type(error).__name__}).", flush=True)
            time.sleep(POLL_SECONDS)

if __name__ == "__main__":
    main()
