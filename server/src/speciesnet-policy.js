const THRESHOLD = 0.79;

function finiteScore(value) {
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
}

function text(value, max = 160) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Convert a SpeciesNet processed classification into the farmer-facing
 * report state. Raw candidate scores and detector confidence are deliberately
 * not accepted as substitutes for processed species confidence.
 */
export function evaluateSpeciesNetPrediction(prediction, threshold = THRESHOLD) {
  const processed = prediction?.processed_classification
    ?? prediction?.processedClassification
    ?? null;
  const label = text(processed?.label ?? processed?.class_name ?? processed?.name);
  const score = finiteScore(processed?.score ?? processed?.confidence);
  const rank = text(processed?.rank ?? processed?.taxonomic_rank).toLowerCase();
  const normalizedThreshold = finiteScore(threshold) ?? THRESHOLD;

  const candidates = Array.isArray(prediction?.raw_classifications)
    ? prediction.raw_classifications.slice(0, 10).map((item) => ({
        label: text(item?.label ?? item?.class_name ?? item?.name, 120),
        score: finiteScore(item?.score ?? item?.confidence),
      })).filter((item) => item.label && item.score !== null)
    : [];

  let reason = null;
  if (!label || score === null) reason = "missing_or_invalid_species_prediction";
  else if (rank !== "species") reason = "species_rank_not_confirmed";
  else if (score < normalizedThreshold) reason = "confidence_below_threshold";
  else if (prediction?.ambiguous === true || prediction?.disagreement === true) reason = "ambiguous_or_disagreeing_models";

  const requiresExpert = Boolean(reason);
  return {
    status: requiresExpert ? "expert_review_required" : "ai_identified_unverified",
    identification: label || null,
    confidence: score,
    confidence_percent: score === null ? null : Math.round(score * 1000) / 10,
    threshold: normalizedThreshold,
    threshold_percent: normalizedThreshold * 100,
    requires_expert_review: requiresExpert,
    final_identification: false,
    verified: false,
    reason,
    candidates,
  };
}

export const SPECIESNET_AUTO_REPORT_THRESHOLD = THRESHOLD;
