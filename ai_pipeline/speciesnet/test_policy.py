import unittest

from policy import evaluate_detection, evaluate_prediction


class SpeciesNetPolicyTests(unittest.TestCase):
    def test_species_level_at_threshold_is_ai_only(self):
        result = evaluate_detection({"processed_classification": {
            "class": "id;mammalia;carnivora;felidae;panthera;tigris;tiger",
            "score": 0.79, "source": "classifier",
        }})
        self.assertEqual(result["status"], "ai_identified_unverified")
        self.assertFalse(result["verified"])
        self.assertFalse(result["final_identification"])

    def test_below_threshold_requires_review(self):
        result = evaluate_detection({"processed_classification": {
            "class": "id;mammalia;carnivora;felidae;panthera;tigris;tiger",
            "score": 0.789, "source": "classifier",
        }})
        self.assertEqual(result["reason"], "confidence_below_threshold")

    def test_class_rollup_requires_review(self):
        result = evaluate_detection({"processed_classification": {
            "class": "id;mammalia;;;;;mammal", "score": 0.99,
            "source": "classifier+rollup_to_class",
        }})
        self.assertEqual(result["status"], "expert_review_required")
        self.assertEqual(result["identification"], "mammal")

    def test_raw_score_never_replaces_processed_score(self):
        result = evaluate_detection({
            "raw_classifications": {"classes": ["tiger"], "scores": [0.99]},
            "processed_classification": {"class": "id;mammalia;carnivora;felidae;panthera;tigris;tiger", "score": None},
        })
        self.assertIsNone(result["confidence"])
        self.assertTrue(result["requires_expert_review"])

    def test_human_detection_is_not_reported_as_wildlife(self):
        result = evaluate_prediction({"detections": [{
            "category": "2", "label": "human", "conf": 0.99,
            "processed_classification": {"class": "id;animalia;chordata;mammalia;homo;sapiens;human", "score": 0.99},
        }]})
        self.assertEqual(result["reason"], "model_failure_or_no_animal_detection")

    def test_disagreeing_animal_detections_require_review(self):
        result = evaluate_prediction({"detections": [
            {"category": "1", "processed_classification": {"class": "id;mammalia;carnivora;felidae;panthera;tigris;tiger", "score": 0.95}},
            {"category": "1", "processed_classification": {"class": "id;mammalia;carnivora;felidae;panthera;leo;lion", "score": 0.96}},
        ]})
        self.assertEqual(result["reason"], "multiple_animal_detections_require_review")


if __name__ == "__main__":
    unittest.main()
