"""Conservative policy for the official SpeciesNet v4 ensemble output."""

from __future__ import annotations

from typing import Any

THRESHOLD = 0.79
NON_SPECIES_LABELS = {"animal", "mammal", "mammalia", "human", "vehicle", "blank", "unknown"}


def _score(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return result if 0.0 <= result <= 1.0 else None


def _taxonomy(value: Any) -> tuple[str | None, bool, dict[str, str | None] | None]:
    if not isinstance(value, str) or not value.strip():
        return None, False, None
    raw = value.strip()
    parts = [part.strip() for part in raw.split(";")]
    if len(parts) != 7:
        return raw[:160], False, None
    taxon_id, class_name, order, family, genus, species, common_name = parts
    is_species = bool(genus and species)
    label = common_name or (f"{genus} {species}" if is_species else species or genus or family or order or class_name)
    return label[:160] or None, is_species, {
        "taxon_id": taxon_id or None,
        "class": class_name or None,
        "order": order or None,
        "family": family or None,
        "genus": genus or None,
        "species": species or None,
        "common_name": common_name or None,
    }


def _raw_candidates(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, dict):
        return []
    classes = raw.get("classes", [])
    scores = raw.get("scores", [])
    if not isinstance(classes, list) or not isinstance(scores, list):
        return []
    candidates = []
    for name, raw_score in list(zip(classes, scores))[:5]:
        score = _score(raw_score)
        if isinstance(name, str) and name.strip() and score is not None:
            candidates.append({"label": name.strip()[:120], "score": score})
    return candidates


def _evaluate_classification(
    taxon_value: Any,
    score_value: Any,
    source_value: Any,
    candidates: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    label, species_rank, taxonomy = _taxonomy(taxon_value)
    score = _score(score_value)
    source = str(source_value or "").strip().lower()
    reason = None

    if not label or score is None:
        reason = "missing_or_invalid_processed_prediction"
    elif "rollup" in source:
        reason = "taxonomic_rollup_requires_review"
    elif "detector" in source:
        reason = "detector_output_not_species_identification"
    elif not source:
        reason = "prediction_source_missing"
    elif not species_rank or label.lower() in NON_SPECIES_LABELS:
        reason = "species_rank_not_confirmed"
    elif score < THRESHOLD:
        reason = "confidence_below_threshold"

    requires_expert = bool(reason)
    return {
        "identification": label,
        "confidence": score,
        "confidence_percent": round(score * 1000) / 10 if score is not None else None,
        "threshold": THRESHOLD,
        "requires_expert_review": requires_expert,
        "status": "expert_review_required" if requires_expert else "ai_identified_unverified",
        "reason": reason,
        "taxonomy": taxonomy,
        "prediction_source": source or None,
        "candidates": candidates or [],
        "verified": False,
        "final_identification": False,
    }


def evaluate_detection(detection: dict[str, Any], threshold: float = THRESHOLD) -> dict[str, Any]:
    """Compatibility adapter for processed-classification records from WLMS test output."""
    processed = detection.get("processed_classification")
    if not isinstance(processed, dict):
        processed = {}
    result = _evaluate_classification(
        processed.get("class"),
        processed.get("score"),
        processed.get("source"),
        _raw_candidates(detection.get("raw_classifications")),
    )
    result["threshold"] = threshold
    if result.get("confidence") is not None and result["confidence"] < threshold:
        result.update({
            "status": "expert_review_required",
            "requires_expert_review": True,
            "reason": "confidence_below_threshold",
        })
    return result


def evaluate_prediction(prediction: dict[str, Any]) -> dict[str, Any]:
    """Use SpeciesNet's final ensemble prediction first; never gate on detector/raw scores."""
    failures = prediction.get("failures") or []
    if failures:
        return {
            "status": "expert_review_required",
            "identification": None,
            "confidence": None,
            "confidence_percent": None,
            "threshold": THRESHOLD,
            "requires_expert_review": True,
            "reason": "speciesnet_component_failure",
            "candidates": _raw_candidates(prediction.get("classifications")),
            "verified": False,
            "final_identification": False,
        }

    # Official SpeciesNet run_model full-ensemble schema.
    if prediction.get("prediction") is not None or prediction.get("prediction_score") is not None:
        return _evaluate_classification(
            prediction.get("prediction"),
            prediction.get("prediction_score"),
            prediction.get("prediction_source"),
            _raw_candidates(prediction.get("classifications")),
        )

    # Compatibility with the processed_classification structure captured in WLMS field tests.
    processed = prediction.get("processed_classification")
    if isinstance(processed, dict):
        return _evaluate_classification(
            processed.get("class"),
            processed.get("score"),
            processed.get("source"),
            _raw_candidates(prediction.get("raw_classifications")),
        )

    detections = prediction.get("detections") or []
    processed_detections = [
        item for item in detections
        if isinstance(item, dict) and str(item.get("category")) == "1" and isinstance(item.get("processed_classification"), dict)
    ]
    evaluated = [
        _evaluate_classification(
            item["processed_classification"].get("class"),
            item["processed_classification"].get("score"),
            item["processed_classification"].get("source"),
            _raw_candidates(item.get("raw_classifications")),
        )
        for item in processed_detections
    ]
    evaluated = [item for item in evaluated if item.get("identification")]
    if len({item["identification"] for item in evaluated}) > 1:
        return {
            "status": "expert_review_required",
            "identification": None,
            "confidence": None,
            "confidence_percent": None,
            "threshold": THRESHOLD,
            "requires_expert_review": True,
            "reason": "multiple_processed_predictions_disagree",
            "candidates": evaluated[:5],
            "verified": False,
            "final_identification": False,
        }
    if evaluated:
        best = max(evaluated, key=lambda item: item["confidence"] if item["confidence"] is not None else -1)
        return best

    return {
        "status": "expert_review_required",
        "identification": None,
        "confidence": None,
        "confidence_percent": None,
        "threshold": THRESHOLD,
        "requires_expert_review": True,
        "reason": "no_species_level_ensemble_prediction",
        "candidates": _raw_candidates(prediction.get("classifications")),
        "verified": False,
        "final_identification": False,
    }
