"""Conservative SpeciesNet v4 policy used by the asynchronous worker."""

from __future__ import annotations

from typing import Any

THRESHOLD = 0.79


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
    parts = [part.strip() for part in value.split(";")]
    if len(parts) != 7:
        return value.strip()[:160], False, None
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


def evaluate_detection(detection: dict[str, Any], threshold: float = THRESHOLD) -> dict[str, Any]:
    processed = detection.get("processed_classification")
    if not isinstance(processed, dict):
        processed = {}
    label, species_rank, taxonomy = _taxonomy(processed.get("class"))
    score = _score(processed.get("score"))
    source = str(processed.get("source") or "").lower()
    raw = detection.get("raw_classifications") or {}
    classes = raw.get("classes", []) if isinstance(raw, dict) else []
    scores = raw.get("scores", []) if isinstance(raw, dict) else []
    candidates = []
    if isinstance(classes, list) and isinstance(scores, list):
        for name, raw_score in list(zip(classes, scores))[:5]:
            parsed = _score(raw_score)
            if isinstance(name, str) and name.strip() and parsed is not None:
                candidates.append({"label": name.strip()[:120], "score": parsed})
    reason = None
    if not label or score is None:
        reason = "missing_or_invalid_processed_prediction"
    elif not species_rank:
        reason = "species_rank_not_confirmed"
    elif "rollup" in source:
        reason = "taxonomic_rollup_requires_review"
    elif score < threshold:
        reason = "confidence_below_threshold"
    return {
        "identification": label,
        "confidence": score,
        "confidence_percent": round(score * 1000) / 10 if score is not None else None,
        "threshold": threshold,
        "requires_expert_review": bool(reason),
        "status": "expert_review_required" if reason else "ai_identified_unverified",
        "reason": reason,
        "taxonomy": taxonomy,
        "candidates": candidates,
        "verified": False,
        "final_identification": False,
    }


def evaluate_prediction(prediction: dict[str, Any]) -> dict[str, Any]:
    failures = prediction.get("failures") or []
    detections = prediction.get("detections") or []
    animal_detections = [
        item for item in detections
        if isinstance(item, dict) and str(item.get("category")) == "1"
    ]
    evaluated = [evaluate_detection(item) for item in animal_detections]
    evaluated = [item for item in evaluated if item.get("identification")]
    if "CLASSIFIER" in failures or "DETECTOR" in failures or not evaluated:
        return {
            "status": "expert_review_required",
            "identification": None,
            "confidence": None,
            "confidence_percent": None,
            "threshold": THRESHOLD,
            "requires_expert_review": True,
            "reason": "model_failure_or_no_animal_detection",
            "candidates": [],
            "verified": False,
            "final_identification": False,
        }
    distinct = {item["identification"] for item in evaluated}
    if len(distinct) > 1:
        return {
            "status": "expert_review_required",
            "identification": None,
            "confidence": None,
            "confidence_percent": None,
            "threshold": THRESHOLD,
            "requires_expert_review": True,
            "reason": "multiple_animal_detections_require_review",
            "candidates": evaluated[:5],
            "verified": False,
            "final_identification": False,
        }
    best = max(evaluated, key=lambda item: item["confidence"] if item["confidence"] is not None else -1)
    return best
