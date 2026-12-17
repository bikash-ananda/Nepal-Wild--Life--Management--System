import json
import unittest
from contextlib import nullcontext
from pathlib import Path

from worker import MAX_ATTEMPTS, build_speciesnet_command, owns_active_lease, recover_exhausted_jobs


class SpeciesNetWorkerCommandTests(unittest.TestCase):
    def test_command_uses_supported_filepaths_and_nepal_ensemble_options(self):
        command = build_speciesnet_command(Path("/data/media/sample.jpg"), Path("/tmp/result.json"))
        self.assertIn("--filepaths", command)
        self.assertIn("/data/media/sample.jpg", command)
        self.assertIn("--predictions_json", command)
        self.assertIn("/tmp/result.json", command)
        self.assertIn("--country", command)
        self.assertIn("NPL", command)
        self.assertIn("--bypass_prompts", command)
        self.assertIn("--noprogress_bars", command)

    def test_command_runs_one_image_batch_in_cpu_mode(self):
        command = build_speciesnet_command(Path("/data/media/sample.jpg"), Path("/tmp/result.json"))
        self.assertEqual(command[command.index("--batch_size") + 1], "1")
        self.assertEqual(command[command.index("--run_mode") + 1], "multi_thread")

class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def fetchall(self):
        return self.rows


class FakeConnection:
    def __init__(self, rows):
        self.rows = rows
        self.calls = []

    def transaction(self):
        return nullcontext()

    def execute(self, query, params=None):
        self.calls.append((query, params))
        if "UPDATE wildlife_ai_jobs" in query:
            return FakeResult(self.rows)
        return FakeResult([])


class SpeciesNetWorkerRecoveryTests(unittest.TestCase):
    def test_expired_exhausted_job_is_moved_to_expert_review(self):
        conn = FakeConnection([{"observation_id": "obs-1", "verification_sample_id": "sample-1"}])
        recovered = recover_exhausted_jobs(conn)
        self.assertEqual(recovered, 1)
        job_sql, job_params = conn.calls[0]
        self.assertIn("status = 'running'", job_sql)
        self.assertIn("locked_until < now()", job_sql)
        self.assertIn("attempt_count >= %s", job_sql)
        result = json.loads(job_params[0])
        self.assertEqual(job_params[1], MAX_ATTEMPTS)
        self.assertEqual(result["status"], "expert_review_required")
        self.assertFalse(result["verified"])
        self.assertEqual(len(conn.calls), 3)
        for query, params in conn.calls[1:]:
            self.assertIn("UPDATE app_records", query)
            fields = json.loads(params[0])
            self.assertEqual(fields["ai_status"], "expert_review_required")
            self.assertTrue(fields["ai_requires_expert_review"])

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

    def test_no_expired_exhausted_jobs_requires_no_record_updates(self):
        conn = FakeConnection([])
        self.assertEqual(recover_exhausted_jobs(conn), 0)
        self.assertEqual(len(conn.calls), 1)


if __name__ == "__main__":
    unittest.main()
