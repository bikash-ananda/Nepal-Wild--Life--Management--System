import unittest

from ai_pipeline.wildlife_ai.model_registry import (
    MODEL_CATALOG,
    ModelEntry,
    get_model,
    list_models,
    runtime_eligibility,
)


class ModelRegistryTests(unittest.TestCase):
    def test_catalog_has_image_and_audio_candidates(self):
        self.assertTrue(list_models(modality="image"))
        self.assertTrue(list_models(modality="audio"))
        self.assertEqual(len(MODEL_CATALOG), len({entry.model_id for entry in MODEL_CATALOG}))

    def test_speciesnet_is_candidate_not_production_enabled(self):
        entry = get_model("google-speciesnet-4.0.3")
        self.assertEqual(entry.lifecycle, "candidate")
        self.assertFalse(entry.production_enabled)
        self.assertFalse(entry.production_validated)

    def test_unapproved_or_unbenchmarked_model_fails_closed(self):
        result = runtime_eligibility("google-speciesnet-4.0.3")
        self.assertFalse(result["eligible"])
        self.assertIn("weights_license_not_approved", result["reasons"])
        self.assertIn("resource_benchmark_missing", result["reasons"])
        self.assertIn("runtime_not_enabled_by_owner", result["reasons"])

    def test_unknown_model_and_modality_are_rejected(self):
        with self.assertRaises(KeyError):
            get_model("not-a-real-model")
        with self.assertRaises(ValueError):
            list_models(modality="thermal")

    def test_model_cannot_be_enabled_without_validation(self):
        with self.assertRaises(ValueError):
            ModelEntry(
                model_id="unsafe",
                display_name="Unsafe",
                provider="test",
                modality="image",
                tasks=("detection",),
                lifecycle="candidate",
                source_url="https://example.invalid/model",
                integration_note="test",
                production_enabled=True,
                production_validated=False,
            )


if __name__ == "__main__":
    unittest.main()
