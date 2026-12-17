import unittest

from ai_pipeline.wildlife_ai.resource_policy import (
    ModelLeaseManager,
    ModelProfile,
    ResourceSnapshot,
    evaluate_admission,
)


GIB = 1024 ** 3


class ResourcePolicyTests(unittest.TestCase):
    def test_admits_model_only_when_peak_plus_margin_fits_above_reserve(self):
        snapshot = ResourceSnapshot(
            total_bytes=8 * GIB,
            available_bytes=5 * GIB,
            system_reserve_bytes=2 * GIB,
        )
        profile = ModelProfile("speciesnet-cpu", measured_peak_bytes=2 * GIB, safety_multiplier=1.25)
        decision = evaluate_admission(snapshot, profile)
        self.assertTrue(decision.admitted)
        self.assertEqual(decision.required_bytes, int(2.5 * GIB))
        self.assertEqual(decision.usable_bytes, 3 * GIB)

    def test_queues_model_when_memory_is_insufficient(self):
        snapshot = ResourceSnapshot(8 * GIB, 3 * GIB, 2 * GIB)
        profile = ModelProfile("speciesnet-cpu", measured_peak_bytes=1 * GIB, safety_multiplier=1.25)
        decision = evaluate_admission(snapshot, profile)
        self.assertFalse(decision.admitted)
        self.assertEqual(decision.reason, "insufficient_memory_keep_job_queued")

    def test_only_one_heavy_model_lease_is_active(self):
        manager = ModelLeaseManager()
        snapshot = ResourceSnapshot(8 * GIB, 6 * GIB, 2 * GIB)
        first, decision = manager.acquire(snapshot, ModelProfile("detector", GIB))
        self.assertTrue(decision.admitted)
        self.assertIsNotNone(first)
        second, blocked = manager.acquire(snapshot, ModelProfile("classifier", GIB))
        self.assertIsNone(second)
        self.assertEqual(blocked.reason, "another_model_lease_is_active")
        self.assertTrue(manager.release(first))
        next_lease, _ = manager.acquire(snapshot, ModelProfile("classifier", GIB))
        self.assertIsNotNone(next_lease)

    def test_stale_or_duplicate_release_does_not_release_current_lease(self):
        manager = ModelLeaseManager()
        snapshot = ResourceSnapshot(8 * GIB, 6 * GIB, 2 * GIB)
        first, _ = manager.acquire(snapshot, ModelProfile("detector", GIB))
        self.assertTrue(manager.release(first))
        second, _ = manager.acquire(snapshot, ModelProfile("classifier", GIB))
        self.assertFalse(manager.release(first))
        self.assertEqual(manager.active_lease, second)

    def test_invalid_or_unknown_memory_estimate_is_rejected(self):
        with self.assertRaises(ValueError):
            ResourceSnapshot(8 * GIB, 9 * GIB, GIB)
        with self.assertRaises(ValueError):
            ModelProfile("unknown", 0)
        with self.assertRaises(ValueError):
            ModelProfile("detector", GIB, max_parallel_inferences=2)

    def test_bool_is_not_a_memory_value(self):
        with self.assertRaises(ValueError):
            ResourceSnapshot(8 * GIB, True, GIB)


if __name__ == "__main__":
    unittest.main()
