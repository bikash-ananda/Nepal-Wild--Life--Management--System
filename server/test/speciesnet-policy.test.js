import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSpeciesNetPrediction, sanitizeSpeciesNetResult } from "../src/speciesnet-policy.js";

test("SpeciesNet taxonomy path at exactly 79 percent becomes an AI-only report", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: {
      class: "9212982e-8a58-4775-a6ac-e9a43110d8f5;mammalia;carnivora;felidae;panthera;tigris;tiger",
      score: 0.79,
      source: "classifier",
    },
  });
  assert.equal(result.status, "ai_identified_unverified");
  assert.equal(result.identification, "tiger");
  assert.equal(result.requires_expert_review, false);
  assert.equal(result.final_identification, false);
  assert.equal(result.verified, false);
});

test("prediction below 79 percent requires expert review", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: {
      class: "9212982e-8a58-4775-a6ac-e9a43110d8f5;mammalia;carnivora;felidae;panthera;tigris;tiger",
      score: 0.789,
      source: "classifier",
    },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.reason, "confidence_below_threshold");
});

test("actual class-level SpeciesNet roll-up requires expert review even at high score", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: {
      class: "f2d233e3-80e3-433d-9687-e29ecc7a467a;mammalia;;;;;mammal",
      score: 0.99,
      source: "classifier+rollup_to_class",
    },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.reason, "species_rank_not_confirmed");
  assert.equal(result.identification, "mammal");
});

test("placeholder common name falls back to valid scientific lineage", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: {
      class: "9212982e-8a58-4775-a6ac-e9a43110d8f5;mammalia;carnivora;felidae;panthera;tigris;no cv result",
      score: 0.967,
      source: "classifier",
    },
  });
  assert.equal(result.status, "ai_identified_unverified");
  assert.equal(result.identification, "panthera tigris");
  assert.equal(result.taxonomy.common_name, null);
});

test("placeholder without species lineage cannot be presented as an identification", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: { class: "no cv result", score: 0.967, source: "classifier" },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.identification, null);
  assert.equal(result.reason, "missing_or_invalid_processed_prediction");
});

test("persisted placeholder results are sanitized at API boundaries", () => {
  const result = sanitizeSpeciesNetResult({
    status: "expert_review_required",
    identification: null,
    detections: [
      {
        identification: "no cv result",
        confidence: 0.967,
        taxonomy: { genus: "panthera", species: "tigris", common_name: "no cv result" },
      },
      { identification: "blank", confidence: 1, taxonomy: null, requires_expert_review: false },
    ],
  });
  assert.equal(result.detections[0].identification, "panthera tigris");
  assert.equal(result.detections[1].identification, null);
  assert.equal(result.detections[1].requires_expert_review, true);
  assert.equal(result.detections[1].reason, "invalid_placeholder_species_label");
});

test("roll-up source cannot be auto-reported as a species", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: {
      class: "id;mammalia;carnivora;felidae;felis;catus;domestic cat",
      score: 0.99,
      source: "classifier+rollup",
    },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.reason, "taxonomic_rollup_requires_review");
});

test("missing/invalid processed confidence cannot fall back to detector or raw scores", () => {
  const result = evaluateSpeciesNetPrediction({
    confidence: 0.99,
    raw_classifications: { classes: ["tiger"], scores: [0.99] },
    processed_classification: { class: "id;mammalia;carnivora;felidae;panthera;tigris;tiger", score: "not-a-number", source: "classifier" },
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.confidence, null);
  assert.equal(result.candidates[0].label, "tiger");
});

test("model disagreement requires expert review even above threshold", () => {
  const result = evaluateSpeciesNetPrediction({
    processed_classification: {
      class: "id;mammalia;carnivora;felidae;panthera;tigris;tiger",
      score: 0.95,
      source: "classifier",
    },
    disagreement: true,
  });
  assert.equal(result.status, "expert_review_required");
  assert.equal(result.reason, "ambiguous_or_disagreeing_models");
});
