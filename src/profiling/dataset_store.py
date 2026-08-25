"""Keeps the profiled CSV around after the request that uploaded it.

Uploads land in a TemporaryDirectory that is deleted as soon as profiling
returns, so anything wanting the raw rows later - re-running a statistical test,
or the agent answering a question the report snapshot cannot - had no file to
open. Each profiled dataset is copied here under its run id so those callers can
find it by run id alone.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from src.agents.persistence import agent_repository

MAX_STORED_BYTES = 64 * 1024 * 1024


def dataset_dir() -> Path:
    path = agent_repository.database_path.parent / "datasets"
    path.mkdir(parents=True, exist_ok=True)
    return path


def dataset_path(run_id: str) -> Path:
    return dataset_dir() / f"{run_id}.csv"


def store_dataset(run_id: str, source: Path) -> Path | None:
    """Copy the profiled CSV so it can be reopened by run id. Oversized files are
    skipped rather than filling the disk; callers must handle a missing file."""
    if not run_id or not source.is_file():
        return None
    if source.stat().st_size > MAX_STORED_BYTES:
        return None
    target = dataset_path(run_id)
    try:
        shutil.copyfile(source, target)
    except OSError:
        return None
    return target


def find_dataset(run_id: str | None) -> Path | None:
    if not run_id:
        return None
    path = dataset_path(run_id)
    return path if path.is_file() else None
