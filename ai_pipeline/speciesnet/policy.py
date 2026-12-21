"""Conservative policy for the official SpeciesNet v4 ensemble output."""

from __future__ import annotations

from typing import Any

THRESHOLD = 0.79
PLACEHOLDER_LABELS = {"blank", "no cv result", "no computer vision result", "none", "null", "n/a", "not available"}
NON_SPECIES_LABELS = {"animal", "mammal", "mammalia", "human", "vehicle", "unknown", *PLACEHOLDER_LABELS}


def _taxonomy_part(value: str) -> str:
    """Drop model placeholders that must never be rendered as a species name."""
    value = value.strip()
    return "" if value.casefold() in PLACEHOLDER_LABELS else value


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
    if raw.casefold() in PLACEHOLDER_LABELS:
        return None, False, None
    parts = [part.strip() for part in raw.split(";")]
    if len(parts) != 7:
        return raw[:160], False, None
    taxon_id, class_name, order, family, genus, species, common_name = (_taxonomy_part(part) for part in parts)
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


def _detection_bbox(value: Any) -> list[float] | None:
    """Keep SpeciesNet's normalized xywh box only when it is safe to render."""
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        return None
    try:
        x, y, width, height = (float(part) for part in value)
    except (TypeError, ValueError, OverflowError):
        return None
    if not all(0.0 <= part <= 1.0 for part in (x, y, width, height)):
        return None
    if width <= 0 or height <= 0 or x + width > 1.001 or y + height > 1.001:
        return None
    return [round(part, 6) for part in (x, y, width, height)]


def _animal_results(prediction: dict[str, Any]) -> list[dict[str, Any]]:
    """Preserve a result for each animal box instead of collapsing a photo to one label."""
    items = prediction.get("detections")
    if not isinstance(items, list):
        return []
    results: list[dict[str, Any]] = []
    for index, item in enumerate(items[:100]):
        if not isinstance(item, dict) or str(item.get("category")) != "1":
            continue
        processed = item.get("processed_classification")
        if isinstance(processed, dict):
            result = _evaluate_classification(
                processed.get("class"),
                processed.get("score"),
                processed.get("source"),
                _raw_candidates(item.get("raw_classifications")),
            )
        else:
            result = {
                "identification": None,
                "confidence": None,
                "confidence_percent": None,
                "threshold": THRESHOLD,
                "requires_expert_review": True,
                "status": "expert_review_required",
                "reason": "species_classification_missing",
                "taxonomy": None,
                "prediction_source": None,
                "candidates": _raw_candidates(item.get("raw_classifications")),
                "verified": False,
                "final_identification": False,
            }
        result.update({
            "detection_index": index,
            "bbox_xywh": _detection_bbox(item.get("bbox")),
            "detection_confidence": _score(item.get("conf")),
        })
        results.append(result)
    return results


def _summarize_animals(detections: list[dict[str, Any]]) -> dict[str, Any]:
    if not detections:
        return {
            "status": "expert_review_required",
            "identification": None,
            "confidence": None,
            "confidence_percent": None,
            "threshold": THRESHOLD,
            "requires_expert_review": True,
            "reason": "no_species_level_ensemble_prediction",
            "candidates": [],
            "verified": False,
            "final_identification": False,
            "animal_count": 0,
            "detections": [],
        }

    identified = [item for item in detections if item.get("identification")]
    labels = {str(item["identification"]).casefold() for item in identified}
    if len(labels) > 1:
        candidates = [
            {
                "label": item["identification"],
                "score": item.get("confidence"),
                "detection_index": item["detection_index"],
            }
            for item in identified
        ]
        return {
            "status": "expert_review_required",
            "identification": None,
            "confidence": None,
            "confidence_percent": None,
            "threshold": THRESHOLD,
            "requires_expert_review": True,
            "reason": "multiple_species_in_image",
            "candidates": candidates[:10],
            "verified": False,
            "final_identification": False,
            "animal_count": len(detections),
            "detections": detections,
        }

    if not identified:
        summary = {
            "status": "expert_review_required",
            "identification": None,
            "confidence": None,
            "confidence_percent": None,
            "threshold": THRESHOLD,
            "requires_expert_review": True,
            "reason": "no_species_level_ensemble_prediction",
            "candidates": [],
            "verified": False,
            "final_identification": False,
        }
    else:
        summary = max(
            identified,
            key=lambda item: item.get("confidence") if item.get("confidence") is not None else -1,
        ).copy()
        summary["requires_expert_review"] = any(item.get("requires_expert_review") for item in detections)
        if summary["requires_expert_review"]:
            summary["status"] = "expert_review_required"
            summary["reason"] = "one_or_more_animal_detections_require_review"

    summary["animal_count"] = len(detections)
    summary["detections"] = detections
    summary["verified"] = False
    summary["final_identification"] = False
    return summary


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

    animal_detections = _animal_results(prediction)

    # Official SpeciesNet run_model full-ensemble schema.
    if prediction.get("prediction") is not None or prediction.get("prediction_score") is not None:
        result = _evaluate_classification(
            prediction.get("prediction"),
            prediction.get("prediction_score"),
            prediction.get("prediction_source"),
            _raw_candidates(prediction.get("classifications")),
        )
        classified_detections = [item for item in animal_detections if item.get("identification")]
        if classified_detections:
            return _summarize_animals(animal_detections)
        result["animal_count"] = len(animal_detections)
        result["detections"] = animal_detections
        if len(animal_detections) > 1:
            result.update({
                "status": "expert_review_required",
                "requires_expert_review": True,
                "reason": "per_animal_species_classification_missing",
            })
        return result

    # Compatibility with the processed_classification structure captured in WLMS field tests.
    processed = prediction.get("processed_classification")
    if isinstance(processed, dict):
        result = _evaluate_classification(
            processed.get("class"),
            processed.get("score"),
            processed.get("source"),
            _raw_candidates(prediction.get("raw_classifications")),
        )
        result["animal_count"] = len(animal_detections)
        result["detections"] = animal_detections
        return result

    return _summarize_animals(animal_detections)
