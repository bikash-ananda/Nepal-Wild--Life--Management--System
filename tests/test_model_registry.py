import unittest

from ai_pipeline.wildlife_ai.model_registry import (
    MODEL_CATALOG,
    get_model,
    list_models,
)


class ModelRegistryTests(unittest.TestCase):
    def test_catalog_has_unique_stable_ids(self):
        ids = [entry.model_id for entry in MODEL_CATALOG]
        self.assertEqual(len(ids), len(set(ids)))

    def test_initial_image_pipeline_candidates_are_registered(self):
        image_ids = {entry.model_id for entry in list_models(modality="image")}
        self.assertTrue({
            "sparrow-megadetector-gate",
            "google-speciesnet",
            "ultralytics-yolo26",
            "openai-clip",
            "google-siglip",
        }.issubset(image_ids))

    def test_audio_and_radar_are_future_modalities(self):
        audio = {entry.model_id for entry in list_models(modality="audio")}
        self.assertIn("birdnet-3", audio)
        self.assertIn("google-perch-v2", audio)
        self.assertEqual(len(list_models(modality="radar")), 1)

    def test_candidate_models_are_not_marked_production_validated(self):
        for entry in MODEL_CATALOG:
            if entry.lifecycle != "existing":
                self.assertFalse(entry.production_validated)
                self.assertIn("verify", entry.license_status)

    def test_unknown_model_and_modality_fail_closed(self):
        with self.assertRaises(KeyError):
            get_model("not-a-real-model")
        with self.assertRaises(ValueError):
            list_models(modality="thermal")


if __name__ == "__main__":
    unittest.main()
