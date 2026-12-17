import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSpeciesNetPrediction } from "../src/speciesnet-policy.js";

test("species-level prediction at 79 percent is an AI report, never expert-verified", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: { label: "Panthera tigris", score: 0.79, rank: "species" },
  });
  assert.equal(result.status, "ai_identified_unverified");
  assert.equal(result.requires_expert_review, false);
  assert.equal(result.final_identification, false);
  assert.equal(result.verified, false);
});

test("prediction below 79 percent requires expert review", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: { label: "Panthera tigris", score: 0.789, rank: "species" },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.reason, "confidence_below_threshold");
});

test("taxonomic roll-up without species rank requires expert review", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: { label: "mammal", score: 0.99, rank: "class" },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.reason, "species_rank_not_confirmed");
});

test("missing/invalid processed confidence cannot fall back to detector/raw score", () => {
  const result = evaluateSpeciesNetPrediction({
    confidence: 0.99,
    raw_classifications: [{ label: "tiger", score: 0.99 }],
    processed_classification: { label: "tiger", score: "not-a-number", rank: "species" },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.confidence, null);
});

test("model disagreement requires expert review even above threshold", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: { label: "tiger", score: 0.95, rank: "species" },
    disagreement: true,
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.reason, "ambiguous_or_disagreeing_models");
});
