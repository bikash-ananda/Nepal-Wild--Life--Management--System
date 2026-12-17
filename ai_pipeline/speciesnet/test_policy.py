import unittest

from policy import evaluate_detection, evaluate_prediction

TIGER = "9212982e-8a58-4775-a6ac-e9a43110d8f5;mammalia;carnivora;felidae;panthera;tigris;tiger"
MAMMAL = "f2d233e3-80e3-433d-9687-e29ecc7a467a;mammalia;;;;;mammal"


class SpeciesNetPolicyTests(unittest.TestCase):
    def test_species_level_at_threshold_is_ai_only(self):
        result = evaluate_detection({"processed_classification": {
            "class": TIGER, "score": 0.79, "source": "classifier",
        }})
        self.assertEqual(result["status"], "ai_identified_unverified")
        self.assertFalse(result["verified"])
        self.assertFalse(result["final_identification"])

    def test_below_threshold_requires_review(self):
        result = evaluate_detection({"processed_classification": {
            "class": TIGER, "score": 0.789, "source": "classifier",
        }})
        self.assertEqual(result["reason"], "confidence_below_threshold")

    def test_class_rollup_requires_review(self):
        result = evaluate_detection({"processed_classification": {
            "class": MAMMAL, "score": 0.99, "source": "classifier+rollup_to_class",
        }})
        self.assertEqual(result["status"], "expert_review_required")
        self.assertEqual(result["identification"], "mammal")

    def test_raw_score_never_replaces_processed_score(self):
        result = evaluate_detection({
            "raw_classifications": {"classes": ["tiger"], "scores": [0.99]},
            "processed_classification": {"class": TIGER, "score": None, "source": "classifier"},
        })
        self.assertIsNone(result["confidence"])
        self.assertTrue(result["requires_expert_review"])

    def test_official_ensemble_species_at_threshold_is_ai_only(self):
        result = evaluate_prediction({
            "prediction": TIGER, "prediction_score": 0.79,
            "prediction_source": "classifier", "model_version": "v4.0.3a",
            "classifications": {"classes": [TIGER], "scores": [0.99]},
        })
        self.assertEqual(result["status"], "ai_identified_unverified")
        self.assertEqual(result["identification"], "tiger")
        self.assertFalse(result["verified"])
        self.assertFalse(result["final_identification"])

    def test_official_taxonomic_rollup_requires_expert(self):
        result = evaluate_prediction({
            "prediction": MAMMAL, "prediction_score": 0.98,
            "prediction_source": "classifier+rollup_to_class",
        })
        self.assertEqual(result["status"], "expert_review_required")
        self.assertEqual(result["reason"], "taxonomic_rollup_requires_review")

    def test_detector_confidence_never_becomes_species_confidence(self):
        result = evaluate_prediction({
            "prediction": "human", "prediction_score": 0.999,
            "prediction_source": "detector",
            "detections": [{"category": "2", "label": "human", "conf": 0.999,
                "processed_classification": {"class": TIGER, "score": 0.999, "source": "classifier"}}],
        })
        self.assertEqual(result["status"], "expert_review_required")
        self.assertEqual(result["reason"], "detector_output_not_species_identification")

    def test_human_detection_is_not_used_by_processed_output_fallback(self):
        result = evaluate_prediction({"detections": [{
            "category": "2", "label": "human", "conf": 0.999,
            "processed_classification": {"class": TIGER, "score": 0.999, "source": "classifier"},
        }]})
        self.assertEqual(result["status"], "expert_review_required")
        self.assertEqual(result["reason"], "no_species_level_ensemble_prediction")

    def test_raw_classifier_candidates_alone_never_pass_threshold(self):
        result = evaluate_prediction({
            "classifications": {"classes": [TIGER], "scores": [0.999]},
            "detections": [{"category": "1", "label": "animal", "conf": 0.99}],
        })
        self.assertEqual(result["status"], "expert_review_required")
        self.assertIsNone(result["confidence"])

    def test_official_prediction_below_threshold_requires_expert(self):
        result = evaluate_prediction({
            "prediction": TIGER, "prediction_score": 0.789,
            "prediction_source": "classifier",
        })
        self.assertEqual(result["reason"], "confidence_below_threshold")

    def test_component_failure_requires_expert_even_with_prediction(self):
        result = evaluate_prediction({
            "failures": ["DETECTOR"], "prediction": TIGER,
            "prediction_score": 0.99, "prediction_source": "classifier",
        })
        self.assertEqual(result["reason"], "speciesnet_component_failure")

    def test_legacy_processed_classification_output_remains_supported(self):
        result = evaluate_prediction({"processed_classification": {
            "class": TIGER, "score": 0.90, "source": "classifier",
        }})
        self.assertEqual(result["status"], "ai_identified_unverified")


if __name__ == "__main__":
    unittest.main()
