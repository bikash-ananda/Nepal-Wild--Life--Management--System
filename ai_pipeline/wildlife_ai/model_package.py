"""Safe local validation and staging for WLMS wildlife model packages.

This module never downloads model weights or enables a runtime. It validates
an extracted SPARROW model package, records file checksums, and optionally
copies it into a model directory without overwriting an existing version.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

MODEL_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
REQUIRED_FILES = ("manifest.toml", "model.onnx", "labels.txt", "MODEL_CARD.md", "LICENSE.md")
MAX_PACKAGE_BYTES = 2 * 1024 * 1024 * 1024


class ModelPackageError(ValueError):
    """The supplied model package is unsafe, incomplete, or invalid."""


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def inspect_model_package(source: str | Path, model_id: str) -> dict:
    """Validate package structure and return a reproducible checksum manifest."""
    if not isinstance(model_id, str) or not MODEL_ID_PATTERN.fullmatch(model_id):
        raise ModelPackageError("Invalid model ID.")
    root = Path(source).expanduser()
    if not root.exists() or not root.is_dir() or root.is_symlink():
        raise ModelPackageError("Model package source must be an existing, non-symlink directory.")

    files: dict[str, dict[str, int | str]] = {}
    total_bytes = 0
    for path in root.rglob("*"):
        if path.is_symlink():
            raise ModelPackageError("Model packages must not contain symbolic links.")
        if path.is_dir():
            continue
        if not path.is_file():
            raise ModelPackageError("Model package contains a non-regular file.")
        relative = path.relative_to(root).as_posix()
        size = path.stat().st_size
        total_bytes += size
        if total_bytes > MAX_PACKAGE_BYTES:
            raise ModelPackageError("Model package exceeds the 2 GiB safety limit.")
        files[relative] = {"size_bytes": size, "sha256": _sha256(path)}

    missing = [name for name in REQUIRED_FILES if name not in files]
    if missing:
        raise ModelPackageError("Model package is missing required files: " + ", ".join(missing))
    if files["model.onnx"]["size_bytes"] <= 0 or files["labels.txt"]["size_bytes"] <= 0:
        raise ModelPackageError("Model weights and labels must not be empty.")

    return {
        "manifest_version": 1,
        "model_id": model_id,
        "package_format": "sparrow-onnx-model",
        "validated_at": datetime.now(timezone.utc).isoformat(),
        "total_size_bytes": total_bytes,
        "files": files,
        "checks": {
            "required_files_present": True,
            "symlinks_rejected": True,
            "sha256_recorded": True,
            "license_file_present": True,
            "license_review": "required_before_enablement",
            "runtime_compatibility": "not_checked",
            "nepal_species_validation": "not_evaluated",
            "production_enablement": False,
        },
    }


def install_model_package(
    source: str | Path,
    model_id: str,
    model_root: str | Path = "data/ai-models",
) -> dict:
    """Copy a validated package into a new model directory; never overwrite."""
    manifest = inspect_model_package(source, model_id)
    target_root = Path(model_root).expanduser()
    target_root.mkdir(parents=True, exist_ok=True)
    if target_root.is_symlink() or not target_root.is_dir():
        raise ModelPackageError("Model root must be a real directory.")
    target = target_root / model_id
    if target.exists() or target.is_symlink():
        raise ModelPackageError("Target model directory already exists; refusing to overwrite.")
    shutil.copytree(Path(source).expanduser(), target, symlinks=False)
    (target / "wlms-install-manifest.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return {**manifest, "installed_path": str(target.resolve())}
