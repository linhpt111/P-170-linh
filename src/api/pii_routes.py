"""PII detection, masking policy, and masked-preview endpoints.

These run before a profiling run so the analyst can see what was detected, change
any classification, pick a masking behaviour per column, and preview the result
before any of it reaches a report.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Request

from src.agents.pii import DEFAULT_MASKING_BY_TYPE, PII_TYPE_LABELS
from src.api.uploads import MAX_CSV_BYTES, save_upload_limited
from src.models.schemas import (
    DatabasePreviewRequest,
    PiiDetectionResult,
    PiiMaskPreviewRequest,
    PiiMaskPreviewResult,
)
from src.profiling import pii_policy
from src.profiling.service import ProfilingService

router = APIRouter()

MASKING_STRATEGIES = [
    {
        "id": "none",
        "label": "Leave unchanged",
        "description": "Show the raw value. Use only for columns cleared by a reviewer.",
        "example": "alice@example.com",
    },
    {
        "id": "partial",
        "label": "Partial mask",
        "description": "Keep enough shape to recognise the value, hide the rest.",
        "example": "al***@example.com",
    },
    {
        "id": "full",
        "label": "Full mask",
        "description": "Replace every character, keeping only that a value exists.",
        "example": "***********",
    },
    {
        "id": "redact",
        "label": "Redact",
        "description": "Remove the value entirely.",
        "example": "[REDACTED]",
    },
    {
        "id": "hash",
        "label": "Hash",
        "description": "One-way digest. Equal values stay equal, originals are unrecoverable.",
        "example": "sha256:9f2c4a1b7e03",
    },
    {
        "id": "tokenize",
        "label": "Tokenize",
        "description": "Stable surrogate key, safe to join on without exposing the value.",
        "example": "tok_9f2c4a1b7e",
    },
]


@router.get("/pii/strategies")
async def list_masking_strategies() -> dict[str, object]:
    """Masking behaviours and the default the platform proposes per PII category."""
    return {
        "strategies": MASKING_STRATEGIES,
        "pii_types": [
            {"id": key, "label": label, "default_masking": DEFAULT_MASKING_BY_TYPE.get(key, "partial")}
            for key, label in PII_TYPE_LABELS.items()
        ],
    }


@router.post("/pii/detect/file", response_model=PiiDetectionResult)
async def detect_file_pii(request: Request) -> PiiDetectionResult:
    """Classify the columns of an uploaded CSV before profiling it."""
    try:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "filename") or not hasattr(upload, "read"):
            raise HTTPException(status_code=422, detail="Form field 'file' is required.")
        filename = Path(upload.filename).name
        if not filename.lower().endswith(".csv"):
            raise HTTPException(status_code=400, detail="Only CSV upload is supported.")

        with TemporaryDirectory() as temp_dir:
            file_path = Path(temp_dir) / filename
            await save_upload_limited(upload, file_path, MAX_CSV_BYTES)
            return ProfilingService().detect_csv_pii(file_path, filename)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.post("/pii/detect/database", response_model=PiiDetectionResult)
async def detect_database_pii(request: DatabasePreviewRequest) -> PiiDetectionResult:
    """Classify the columns of a database table using a bounded sample."""
    try:
        return ProfilingService().detect_database_pii(
            request.connection,
            request.table_name,
            request.schema_name,
            request.limit,
        )
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.post("/pii/preview", response_model=PiiMaskPreviewResult)
async def preview_masking(request: PiiMaskPreviewRequest) -> PiiMaskPreviewResult:
    """Apply the chosen policies to sample rows so the analyst sees the effect first."""
    try:
        return pii_policy.preview_masking(request.rows, request.policies)
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))
