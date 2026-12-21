const THRESHOLD = 0.79;
const PLACEHOLDER_LABELS = new Set(["blank", "no cv result", "no computer vision result", "none", "null", "n/a", "not available"]);

function finiteScore(value) {
  if (typeof value === "boolean" || value === null || value === undefined || value === "") return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
}

function text(value, max = 160) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function usableTaxonomyPart(value) {
  const part = text(value, 160);
  return PLACEHOLDER_LABELS.has(part.toLowerCase()) ? "" : part;
}

function labelFromTaxonomy(value, taxonomy) {
  const label = text(value, 160);
  if (!PLACEHOLDER_LABELS.has(label.toLowerCase())) return label || null;
  const genus = usableTaxonomyPart(taxonomy?.genus);
  const species = usableTaxonomyPart(taxonomy?.species);
  return genus && species ? `${genus} ${species}` : null;
}

export function sanitizeSpeciesNetIdentification(value, taxonomy = null) {
  return labelFromTaxonomy(value, taxonomy);
}

/**
 * SpeciesNet v4 processed_classification.class is a semicolon-delimited
 * taxonomy path: UUID;Class;Order;Family;Genus;Species;Common name.
 * A species-level result requires BOTH genus and species fields. A short
 * label, class roll-up, or missing lineage is never promoted to species.
 */
function taxonomyFromProcessedClass(value) {
  const raw = text(value, 500);
  if (!raw) return { label: "", rank: "", taxonomy: null };
  if (PLACEHOLDER_LABELS.has(raw.toLowerCase())) return { label: "", rank: "", taxonomy: null };
  const parts = raw.split(";").map((part) => part.trim());
  if (parts.length !== 7) {
    return { label: raw, rank: "", taxonomy: null };
  }
  const [taxonId, className, order, family, genus, species, commonName] = parts.map(usableTaxonomyPart);
  const hasSpecies = Boolean(genus && species);
  const label = labelFromTaxonomy(commonName, { genus, species })
    || (hasSpecies ? genus + " " + species : species || genus || family || order || className);
  return {
    label: text(label, 160),
    rank: hasSpecies ? "species" : className ? "higher_taxon" : "",
    taxonomy: { taxon_id: taxonId || null, class: className || null, order: order || null, family: family || null, genus: genus || null, species: species || null, common_name: commonName || null },
  };
}

/** Sanitize already-persisted results at API boundaries without rewriting source records. */
export function sanitizeSpeciesNetResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const result = { ...value };
  const originalIdentification = text(result.identification, 160);
  result.identification = labelFromTaxonomy(originalIdentification, result.taxonomy);
  if (originalIdentification && !result.identification) {
    result.requires_expert_review = true;
    result.final_identification = false;
    result.verified = false;
    result.reason = result.reason || "invalid_placeholder_species_label";
    if (result.status === "ai_identified_unverified") result.status = "expert_review_required";
  }
  if (Array.isArray(result.detections)) {
    result.detections = result.detections.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
      const detection = { ...entry };
      const originalLabel = text(detection.identification, 160);
      detection.identification = labelFromTaxonomy(originalLabel, detection.taxonomy);
      if (originalLabel && !detection.identification) {
        detection.requires_expert_review = true;
        detection.verified = false;
        detection.final_identification = false;
        detection.reason = detection.reason || "invalid_placeholder_species_label";
      }
      return detection;
    });
  }
  if (Array.isArray(result.candidates)) {
    result.candidates = result.candidates.filter((candidate) => {
      const label = text(candidate?.label, 160);
      return label && !PLACEHOLDER_LABELS.has(label.toLowerCase());
    });
  }
  return result;
}

function rawCandidates(raw) {
  if (Array.isArray(raw)) {
    return raw.slice(0, 10).map((item) => ({
      label: text(item?.class ?? item?.label ?? item?.class_name ?? item?.name, 120),
      score: finiteScore(item?.score ?? item?.confidence),
    })).filter((item) => item.label && item.score !== null);
  }
  if (raw && typeof raw === "object" && Array.isArray(raw.classes) && Array.isArray(raw.scores)) {
    return raw.classes.slice(0, 10).map((label, index) => ({
      label: text(label, 120),
      score: finiteScore(raw.scores[index]),
    })).filter((item) => item.label && item.score !== null);
  }
  return [];
}

/**
 * Only SpeciesNet's processed ensemble score is eligible for the 79% gate.
 * Detector confidence and raw classifier candidates are never substitutes.
 */
export function evaluateSpeciesNetPrediction(prediction, threshold = THRESHOLD) {
  const processed = prediction?.processed_classification ?? prediction?.processedClassification ?? null;
  const taxonomy = taxonomyFromProcessedClass(processed?.class ?? processed?.label ?? processed?.class_name ?? processed?.name);
  const label = taxonomy.label;
  const score = finiteScore(processed?.score ?? processed?.confidence);
  const explicitRank = text(processed?.rank ?? processed?.taxonomic_rank).toLowerCase();
  const rank = explicitRank || taxonomy.rank;
  const source = text(processed?.source, 100).toLowerCase();
  const normalizedThreshold = finiteScore(threshold) ?? THRESHOLD;
  const candidates = rawCandidates(prediction?.raw_classifications ?? prediction?.rawClassifications);

  let reason = null;
  if (!label || score === null) reason = "missing_or_invalid_processed_prediction";
  else if (rank !== "species") reason = "species_rank_not_confirmed";
  else if (source.includes("rollup_to_class") || source.includes("rollup")) reason = "taxonomic_rollup_requires_review";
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
    taxonomy: taxonomy.taxonomy,
    candidates,
  };
}

export const SPECIESNET_AUTO_REPORT_THRESHOLD = THRESHOLD;
