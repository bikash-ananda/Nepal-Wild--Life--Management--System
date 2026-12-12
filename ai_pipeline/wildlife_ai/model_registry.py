"""Curated candidate catalog for the WLMS Multimodal AI Model Hub.

Entries describe integration candidates, not installed or validated models.
License fields deliberately require verification against the exact artifact.
"""

from __future__ import annotations

from dataclasses import dataclass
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
    integration_note: str
    source_url: str
    license_status: str = "verify_exact_code_weights_and_dataset_terms"
    production_validated: bool = False


MODEL_CATALOG: tuple[ModelEntry, ...] = (
    ModelEntry(
        "sparrow-megadetector-gate", "SPARROW + MegaDetector-compatible gate",
        "Microsoft SPARROW / MegaDetector", "image",
        ("animal_person_vehicle_detection",), "existing",
        "Existing private inference path; reuse its output rather than duplicating the detector.",
        "https://github.com/microsoft/SPARROW-Engine",
    ),
    ModelEntry(
        "google-speciesnet", "Google SpeciesNet", "Google", "image",
        ("wildlife_species_classification", "camera_trap_detection"), "candidate",
        "A SpeciesNet output adapter exists in the research package; runtime and artifact are not deployed.",
        "https://github.com/google/cameratrapai",
    ),
    ModelEntry(
        "ultralytics-yolo26", "Ultralytics YOLO26", "Ultralytics", "image",
        ("object_detection", "classification", "segmentation"), "candidate",
        "Evaluate exact pretrained class map and license; generic weights are not a Nepal species classifier.",
        "https://github.com/ultralytics/ultralytics",
    ),
    ModelEntry(
        "openai-clip", "OpenAI CLIP", "OpenAI", "image",
        ("image_text_embedding", "similarity_retrieval"), "candidate",
        "Use for retrieval/ranking only; similarity is not verified species identity.",
        "https://github.com/openai/CLIP",
    ),
    ModelEntry(
        "google-siglip", "Google SigLIP", "Google", "image",
        ("image_text_embedding", "similarity_retrieval"), "candidate",
        "Alternative image-text embedding provider; benchmark against CLIP on local holdout.",
        "https://github.com/google-research/big_vision",
    ),
    ModelEntry(
        "google-perch-v2", "Google Perch v2", "Google", "audio",
        ("bioacoustic_classification", "audio_embedding"), "planned",
        "Audio pipeline candidate; check exact release artifacts and use terms.",
        "https://github.com/google-research/perch",
    ),
    ModelEntry(
        "birdnet-3", "BirdNET 3.0", "BirdNET", "audio",
        ("bird_species_classification", "bioacoustic_detection"), "planned",
        "Prioritize for bird calls; do not assume equal coverage of all mammal sounds.",
        "https://github.com/birdnet-team/BirdNET-Analyzer",
    ),
    ModelEntry(
        "meta-sam2", "Meta SAM 2", "Meta", "image",
        ("promptable_segmentation", "video_segmentation"), "planned",
        "Optional segmentation stage; masks do not establish species identity.",
        "https://github.com/facebookresearch/sam2",
    ),
    ModelEntry(
        "radar-provider-contract", "Vendor-neutral radar provider", "WLMS", "radar",
        ("signal_ingestion", "track_extraction"), "planned",
        "Contract and data model only; no radar model or sensor is selected.",
        "https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System",
    ),
)


def list_models(*, modality: str | None = None) -> tuple[ModelEntry, ...]:
    """Return immutable catalog entries, optionally filtered by modality."""
    if modality is None:
        return MODEL_CATALOG
    if modality not in {"image", "audio", "radar", "speech"}:
        raise ValueError("unsupported modality")
    return tuple(entry for entry in MODEL_CATALOG if entry.modality == modality)


def get_model(model_id: str) -> ModelEntry:
    """Look up one exact, stable model ID."""
    for entry in MODEL_CATALOG:
        if entry.model_id == model_id:
            return entry
    raise KeyError(model_id)
