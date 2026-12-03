"""JSON columns: how structured values are written to and read from text fields."""

from __future__ import annotations

import json
from typing import Any


def _json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, default=str)


def _load_json(value: str | None, fallback: Any) -> Any:
    if not value:
        return fallback
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return fallback
