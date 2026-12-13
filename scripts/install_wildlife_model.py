#!/usr/bin/env python3
"""Validate or stage an extracted SPARROW model package without enabling it."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from ai_pipeline.wildlife_ai.model_package import (  # noqa: E402
    ModelPackageError,
    inspect_model_package,
    install_model_package,
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, help="Extracted model package directory")
    parser.add_argument("--model-id", default="MDV6-mit-yolov9-c")
    parser.add_argument("--model-root", default="data/ai-models")
    parser.add_argument("--install", action="store_true", help="Copy into model-root; never overwrites")
    args = parser.parse_args()
    try:
        result = (
            install_model_package(args.source, args.model_id, args.model_root)
            if args.install
            else inspect_model_package(args.source, args.model_id)
        )
    except (ModelPackageError, OSError) as error:
        print(json.dumps({"ok": False, "error": str(error)}), file=sys.stderr)
        return 2
    print(json.dumps({"ok": True, **result}, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
