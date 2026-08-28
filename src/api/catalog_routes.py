"""Configuration catalogs and statistical-test eligibility.

The UI builds its configuration screens from these responses instead of holding a
second copy of the metric, rule, and test definitions. When the backend gains a
rule, the picker gains it too.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Query, Request

from src.agents.persistence import agent_repository
from src.analysis import test_eligibility
from src.api.pii_routes import MASKING_STRATEGIES
from src.api.uploads import MAX_CSV_BYTES, save_upload_limited
from src.models.schemas import (
    DatabaseTableRequest,
    DataQualityRule,
    TestEligibilityRequest,
    TestEligibilityResult,
)
from src.profiling.planner import METRIC_GROUP_LABELS, METRIC_GROUPS
from src.profiling.quality_rules import RULE_CATALOG, suggest_rules
from src.profiling.service import ProfilingService

router = APIRouter()

SECTION_CATALOG = [
    {"id": "schema", "label": "Schema", "description": "Column names and inferred data types."},
    {"id": "columns", "label": "Column metrics", "description": "Nulls, distincts, ranges, samples, top values."},
    {"id": "correlations", "label": "Correlations", "description": "Pairwise numeric relationships."},
    {"id": "findings", "label": "Findings", "description": "Analyst-facing data quality observations."},
    {"id": "quality_summary", "label": "Quality summary", "description": "Aggregate severity counts."},
    {"id": "validations", "label": "Validation results", "description": "Outcome of each configured rule."},
    {"id": "hypothesis_tests", "label": "Hypothesis tests", "description": "Statistical test results."},
    {"id": "pii", "label": "PII and masking", "description": "Detected sensitive columns and their masking."},
    {"id": "cleaning", "label": "Cleaning recommendations", "description": "Suggested, never-applied fixes."},
]


@router.get("/profiling/catalog")
async def profiling_catalog() -> dict[str, object]:
    """Everything the configuration screens need to render their choices."""
    return {
        "metric_groups": [
            {
                "id": group,
                "label": METRIC_GROUP_LABELS.get(group, group),
                "metrics": [metric.value for metric in metrics],
            }
            for group, metrics in METRIC_GROUPS.items()
        ],
        "rules": RULE_CATALOG,
        "sections": SECTION_CATALOG,
        "masking_strategies": MASKING_STRATEGIES,
        "tests": [
            {
                "test_type": definition["test_type"],
                "title": definition["title"],
                "roles": definition["roles"],
            }
            for definition in test_eligibility.TEST_DEFINITIONS
        ],
    }


@router.post("/analysis/test-eligibility/columns", response_model=TestEligibilityResult)
async def eligibility_from_columns(request: TestEligibilityRequest) -> TestEligibilityResult:
    """Eligibility from a schema the client already has; no source access needed."""
    return test_eligibility.evaluate(
        request.columns,
        request.distinct_counts,
        request.source_name,
    )


@router.post("/analysis/test-eligibility/file", response_model=TestEligibilityResult)
async def eligibility_from_file(request: Request) -> TestEligibilityResult:
    """Eligibility for an uploaded CSV, using real cardinality rather than types alone."""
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
            return ProfilingService().csv_test_eligibility(file_path, filename)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.post("/analysis/test-eligibility/database", response_model=TestEligibilityResult)
async def eligibility_from_database(request: DatabaseTableRequest) -> TestEligibilityResult:
    """Eligibility for a database table, computed with pushdown distinct counts."""
    try:
        return ProfilingService().database_test_eligibility(
            request.connection,
            request.table_name,
            request.schema_name,
        )
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.get("/profiling/rules/suggest", response_model=list[DataQualityRule])
async def suggest_rules_for_report(
    run_id: str = Query(..., min_length=1, max_length=128),
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
) -> list[DataQualityRule]:
    """Starter rules derived from a previous run, offered for review before reuse."""
    record = agent_repository.get_profile_report(run_id, user_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return suggest_rules(record.report.columns, record.report.dataset_summary.row_count)
