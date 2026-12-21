import hashlib
import json
import os
import tempfile
import unittest
from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import worker
from worker import (
    MAX_ATTEMPTS,
    build_speciesnet_command,
    claim_jobs,
    complete_job,
    owns_active_lease,
    reconcile_jobs,
    recover_exhausted_jobs,
    run_speciesnet,
    validate_database_settings,
    verify_model_cache,
)


class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def fetchall(self):
        return self.rows

    def fetchone(self):
        return self.rows[0] if self.rows else None


class FakeConnection:
    def __init__(self, responses=None):
        self.responses = list(responses or [])
        self.calls = []

    def transaction(self):
        return nullcontext()

    def execute(self, query, params=None):
        self.calls.append((query, params))
        response = self.responses.pop(0) if self.responses else []
        return response if isinstance(response, FakeResult) else FakeResult(response)


class SpeciesNetWorkerCommandTests(unittest.TestCase):
    def test_command_uses_supported_filepaths_and_nepal_ensemble_options(self):
        image_path = Path("/data/media/sample.jpg")
        output_path = Path("/tmp/result.json")
        command = build_speciesnet_command(image_path, output_path)
        self.assertIn("--filepaths", command)
        self.assertIn(str(image_path), command)
        self.assertIn("--predictions_json", command)
        self.assertIn(str(output_path), command)
        self.assertIn("--country", command)
        self.assertIn("NPL", command)
        self.assertIn("--bypass_prompts", command)
        self.assertIn("--noprogress_bars", command)

    def test_command_accepts_bounded_multiple_filepaths(self):
        paths = [Path("/data/media/a.jpg"), Path("/data/media/b.jpg")]
        command = build_speciesnet_command(paths, Path("/tmp/result.json"))
        start = command.index("--filepaths") + 1
        end = command.index("--predictions_json")
        self.assertEqual(command[start:end], [str(path) for path in paths])
        self.assertEqual(command[command.index("--batch_size") + 1], "1")
        self.assertEqual(command[command.index("--run_mode") + 1], "multi_thread")

    def test_run_speciesnet_maps_each_output_to_its_requested_image(self):
        paths = [Path("/data/media/a.jpg"), Path("/data/media/b.jpg")]

        def fake_run(command, **_kwargs):
            start = command.index("--filepaths") + 1
            end = command.index("--predictions_json")
            output = Path(command[end + 1])
            output.write_text(json.dumps({"predictions": [
                {"filepath": command[start], "prediction": "animal-a"},
                {"filepath": command[start + 1], "prediction": "animal-b"},
            ]}), encoding="utf-8")
            return SimpleNamespace(returncode=0, stderr="", stdout="")

        with patch.object(worker.subprocess, "run", side_effect=fake_run):
            results = run_speciesnet(paths)
        self.assertEqual(results[str(paths[0].resolve())]["prediction"], "animal-a")
        self.assertEqual(results[str(paths[1].resolve())]["prediction"], "animal-b")


class SpeciesNetWorkerCacheTests(unittest.TestCase):
    def test_verified_model_manifest_accepts_matching_artifact_hash(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            artifact = root / "classifier.bin"
            artifact.write_bytes(b"locally provisioned test artifact")
            digest = hashlib.sha256(artifact.read_bytes()).hexdigest()
            manifest = root / "wlms-model-manifest.json"
            manifest.write_text(json.dumps({
                "model_id": worker.MODEL,
                "package_version": "5.0.6",
                "artifacts": [{"path": artifact.name, "sha256": digest}],
            }), encoding="utf-8")
            with patch.object(worker, "CACHE_ROOT", root), patch.object(worker, "speciesnet_package_version", return_value="5.0.6"):
                result = verify_model_cache(manifest)
        self.assertEqual(result["artifacts_verified"], 1)
        self.assertEqual(result["artifacts"][0]["sha256"], digest)

    def test_verified_model_manifest_rejects_checksum_mismatch(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            artifact = root / "classifier.bin"
            artifact.write_bytes(b"changed artifact")
            manifest = root / "wlms-model-manifest.json"
            manifest.write_text(json.dumps({
                "model_id": worker.MODEL,
                "package_version": "5.0.6",
                "artifacts": [{"path": artifact.name, "sha256": "0" * 64}],
            }), encoding="utf-8")
            with patch.object(worker, "CACHE_ROOT", root), patch.object(worker, "speciesnet_package_version", return_value="5.0.6"):
                with self.assertRaisesRegex(RuntimeError, "checksum_mismatch"):
                    verify_model_cache(manifest)

    def test_model_manifest_cannot_reference_artifact_outside_cache(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            outside = root.parent / "wlms-external-test-artifact.bin"
            outside.write_bytes(b"outside")
            manifest = root / "wlms-model-manifest.json"
            manifest.write_text(json.dumps({
                "model_id": worker.MODEL,
                "package_version": "5.0.6",
                "artifacts": [{"path": "../wlms-external-test-artifact.bin", "sha256": hashlib.sha256(b"outside").hexdigest()}],
            }), encoding="utf-8")
            try:
                with patch.object(worker, "CACHE_ROOT", root), patch.object(worker, "speciesnet_package_version", return_value="5.0.6"):
                    with self.assertRaisesRegex(RuntimeError, "artifact_missing"):
                        verify_model_cache(manifest)
            finally:
                outside.unlink(missing_ok=True)


class SpeciesNetWorkerDatabaseTests(unittest.TestCase):
    def test_worker_requires_own_non_application_credentials(self):
        with patch.dict(os.environ, {"PGUSER": "worker", "PGPASSWORD": "test-secret", "SPECIESNET_APP_DB_USER": "app"}, clear=True):
            validate_database_settings()
        with patch.dict(os.environ, {"PGUSER": "app", "PGPASSWORD": "test-secret", "SPECIESNET_APP_DB_USER": "app"}, clear=True):
            with self.assertRaisesRegex(RuntimeError, "must_not_use_application"):
                validate_database_settings()
        with patch.dict(os.environ, {"PGUSER": "worker", "SPECIESNET_APP_DB_USER": "app"}, clear=True):
            with self.assertRaisesRegex(RuntimeError, "credentials_missing"):
                validate_database_settings()

    def test_expired_exhausted_jobs_are_moved_to_expert_review(self):
        conn = FakeConnection([{"id": "job-1"}])
        recovered = recover_exhausted_jobs(conn)
        self.assertEqual(recovered, 1)
        query, params = conn.calls[0]
        self.assertIn("status = 'running'", query)
        self.assertIn("locked_until < now()", query)
        self.assertIn("attempt_count >= %s", query)
        result = json.loads(params[0])
        self.assertEqual(params[1], MAX_ATTEMPTS)
        self.assertEqual(result["status"], "expert_review_required")
        self.assertFalse(result["verified"])
        self.assertEqual(len(conn.calls), 1)

    def test_claim_jobs_is_bounded_and_uses_skip_locked(self):
        conn = FakeConnection([[{"id": "job-1"}]])
        jobs = claim_jobs(conn, batch_size=99)
        self.assertEqual(jobs, [{"id": "job-1"}])
        query, params = conn.calls[0]
        self.assertIn("FOR UPDATE SKIP LOCKED", query)
        self.assertEqual(params, (MAX_ATTEMPTS, 8))

    def test_reconciliation_returns_only_count_and_is_idempotent_api_call(self):
        conn = FakeConnection([[{"affected": 17}]])
        count = reconcile_jobs(conn, limit=17, apply=True)
        self.assertEqual(count, 17)
        self.assertIn("wlms_reconcile_speciesnet_jobs", conn.calls[0][0])
        self.assertEqual(conn.calls[0][1], (17, True))

    def test_expired_or_superseded_worker_cannot_complete_a_job(self):
        job = {"attempt_count": 2}
        self.assertTrue(owns_active_lease({
            "status": "running", "attempt_count": 2, "lease_valid": True,
        }, job))
        self.assertFalse(owns_active_lease({
            "status": "running", "attempt_count": 2, "lease_valid": False,
        }, job))
        self.assertFalse(owns_active_lease({
            "status": "running", "attempt_count": 3, "lease_valid": True,
        }, job))
        self.assertFalse(owns_active_lease({
            "status": "expert_review_required", "attempt_count": 2, "lease_valid": True,
        }, job))

    def test_completion_writes_only_durable_job_result(self):
        conn = FakeConnection([
            [{"status": "running", "attempt_count": 1, "lease_valid": True}],
            [],
        ])
        job = {"id": "job-1", "attempt_count": 1}
        prediction = {"prediction": "taxon;mammalia;carnivora;felidae;panthera;tigris;tiger", "prediction_score": 0.9, "prediction_source": "classifier"}
        cache_info = {"artifacts": [{"path": "classifier.bin", "sha256": "a" * 64}]}
        with patch.object(worker, "MODEL_CACHE_INFO", cache_info):
            self.assertTrue(complete_job(conn, job, prediction))
        self.assertEqual(len(conn.calls), 2)
        self.assertIn("UPDATE wildlife_ai_jobs", conn.calls[1][0])
        result = json.loads(conn.calls[1][1][1])
        self.assertEqual(result["model_artifacts"], cache_info["artifacts"])
        self.assertTrue(all("app_records" not in sql for sql, _ in conn.calls))

    def test_no_expired_exhausted_jobs_requires_no_record_updates(self):
        conn = FakeConnection([[]])
        self.assertEqual(recover_exhausted_jobs(conn), 0)
        self.assertEqual(len(conn.calls), 1)


if __name__ == "__main__":
    unittest.main()
