"""Metadata-only WLMS model registry; entries are not runtime enablement."""
from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Literal

Modality = Literal["image", "audio", "radar", "speech"]
Lifecycle = Literal["existing", "candidate", "planned"]


@dataclass(frozen=True)
class ModelEntry:
    model_id: str
    display_name: str
    provider: str
    modality: Modality
    tasks: tuple[str, ...]
    lifecycle: Lifecycle
    source_url: str
    integration_note: str
    code_license_status: str = "verify"
    weights_license_status: str = "verify_exact_artifact"
    artifact_sha256: str | None = None
    measured_peak_rss_bytes: int | None = None
    production_enabled: bool = False
    production_validated: bool = False

    def __post_init__(self) -> None:
        if not self.model_id or not self.model_id.strip():
            raise ValueError("model_id is required")
        if not self.tasks:
            raise ValueError("at least one task is required")
        if self.production_enabled and not self.production_validated:
            raise ValueError("a model cannot be production-enabled before validation")
        if self.measured_peak_rss_bytes is not None and (
            isinstance(self.measured_peak_rss_bytes, bool)
            or not isinstance(self.measured_peak_rss_bytes, int)
            or self.measured_peak_rss_bytes <= 0
        ):
            raise ValueError("measured_peak_rss_bytes must be a positive integer")


MODEL_CATALOG: tuple[ModelEntry, ...] = (
    ModelEntry(
        model_id="sparrow-megadetector-gate",
        display_name="Existing SPARROW animal/person/vehicle detector",
        provider="WLMS private inference service",
        modality="image",
        tasks=("animal_detection", "person_detection", "vehicle_detection"),
        lifecycle="existing",
        source_url="https://github.com/microsoft/SPARROW-Engine",
        integration_note="Reuse existing detector output; do not run a duplicate MegaDetector in the SpeciesNet production path.",
    ),
    ModelEntry(
        model_id="google-speciesnet-4.0.3",
        display_name="Google SpeciesNet 4.0.3",
        provider="Google",
        modality="image",
        tasks=("wildlife_species_classification",),
        lifecycle="candidate",
        source_url="https://github.com/google/cameratrapai",
        integration_note="Classifier candidate; use SPARROW boxes and validate the pinned output schema, weights and Nepal holdout.",
    ),
    ModelEntry(
        model_id="ultralytics-yolo26",
        display_name="Ultralytics YOLO26",
        provider="Ultralytics",
        modality="image",
        tasks=("generic_object_detection",),
        lifecycle="candidate",
        source_url="https://github.com/ultralytics/ultralytics",
        integration_note="Generic pretrained weights are not a monkey/species detector; evaluate exact classes and commercial terms.",
    ),
    ModelEntry(
        model_id="openai-clip",
        display_name="OpenAI CLIP",
        provider="OpenAI",
        modality="image",
        tasks=("image_text_embedding", "similarity_retrieval"),
        lifecycle="candidate",
        source_url="https://github.com/openai/CLIP",
        integration_note="Use for retrieval/ranking experiments only; similarity is not a verified species identity.",
    ),
    ModelEntry(
        model_id="google-siglip",
        display_name="Google SigLIP",
        provider="Google",
        modality="image",
        tasks=("image_text_embedding", "similarity_retrieval"),
        lifecycle="candidate",
        source_url="https://github.com/google-research/big_vision",
        integration_note="Alternative image-text embedding; compare on the same reviewed Nepal holdout.",
    ),
    ModelEntry(
        model_id="birdnet-3",
        display_name="BirdNET 3",
        provider="BirdNET",
        modality="audio",
        tasks=("bird_sound_classification",),
        lifecycle="planned",
        source_url="https://github.com/birdnet-team/BirdNET-Analyzer",
        integration_note="Future audio pipeline; check exact release and artifact terms before use.",
    ),
    ModelEntry(
        model_id="google-perch-v2",
        display_name="Google Perch v2",
        provider="Google",
        modality="audio",
        tasks=("bioacoustic_classification", "audio_embedding"),
        lifecycle="planned",
        source_url="https://github.com/google-research/perch",
        integration_note="Future bioacoustic candidate; no runtime or model artifact is selected.",
    ),
)


def list_models(*, modality: str | None = None) -> tuple[ModelEntry, ...]:
    if modality is None:
        return MODEL_CATALOG
    if modality not in {"image", "audio", "radar", "speech"}:
        raise ValueError("unsupported modality")
    return tuple(entry for entry in MODEL_CATALOG if entry.modality == modality)


def get_model(model_id: str) -> ModelEntry:
    for entry in MODEL_CATALOG:
        if entry.model_id == model_id:
            return entry
    raise KeyError(model_id)


def runtime_eligibility(model_id: str) -> dict[str, object]:
    """Fail closed until both license, checksum and benchmark evidence are recorded."""
    entry = get_model(model_id)
    reasons = []
    if entry.code_license_status != "approved":
        reasons.append("code_license_not_approved")
    if entry.weights_license_status != "approved":
        reasons.append("weights_license_not_approved")
    if not entry.artifact_sha256:
        reasons.append("artifact_checksum_missing")
    elif not re.fullmatch(r"[a-fA-F0-9]{64}", entry.artifact_sha256):
        reasons.append("artifact_checksum_invalid")
    if entry.measured_peak_rss_bytes is None:
        reasons.append("resource_benchmark_missing")
    if not entry.production_validated:
        reasons.append("production_validation_missing")
    if not entry.production_enabled:
        reasons.append("runtime_not_enabled_by_owner")
    return {"eligible": not reasons, "reasons": reasons}
