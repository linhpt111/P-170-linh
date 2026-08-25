"""Statistical test endpoints.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""


from fastapi import APIRouter, HTTPException, Request

from src.api.deps import (
    _form_float,
    _optional_form_text,
    _parse_test_specs,
    _required_form_text,
    _run_uploaded_csv_analysis,
)
from src.models.schemas import (
    DatabaseStatisticalTestRequest,
    StatisticalTestBatchResult,
    StatisticalTestResult,
)
from src.profiling.service import ProfilingService

router = APIRouter()


@router.post("/analysis/statistical-test/file", response_model=StatisticalTestResult)
async def run_file_statistical_test(request: Request) -> StatisticalTestResult:
    """Upload a CSV file and run one analyst statistical test."""
    try:
        return await _run_uploaded_csv_analysis(
            request,
            lambda form, file_path, filename: ProfilingService().run_csv_statistical_test(
                file_path=file_path,
                source_name=filename,
                test_type=_required_form_text(form, "test_type"),
                alpha=_form_float(form, "alpha", 0.05),
                x_column=_optional_form_text(form, "x_column"),
                y_column=_optional_form_text(form, "y_column"),
                value_column=_optional_form_text(form, "value_column"),
                group_column=_optional_form_text(form, "group_column"),
            ),
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/analysis/pearson-correlation/file", response_model=StatisticalTestResult)
async def run_file_pearson_correlation(request: Request) -> StatisticalTestResult:
    """Run Pearson correlation for two numeric CSV columns."""
    return await _run_uploaded_csv_analysis(
        request,
        lambda form, file_path, filename: ProfilingService().run_csv_pearson_correlation(
            file_path,
            filename,
            _required_form_text(form, "x_column"),
            _required_form_text(form, "y_column"),
            _form_float(form, "alpha", 0.05),
        ),
    )


@router.post("/analysis/spearman-correlation/file", response_model=StatisticalTestResult)
async def run_file_spearman_correlation(request: Request) -> StatisticalTestResult:
    """Run Spearman correlation for two numeric CSV columns."""
    return await _run_uploaded_csv_analysis(
        request,
        lambda form, file_path, filename: ProfilingService().run_csv_spearman_correlation(
            file_path,
            filename,
            _required_form_text(form, "x_column"),
            _required_form_text(form, "y_column"),
            _form_float(form, "alpha", 0.05),
        ),
    )


@router.post("/analysis/independent-t-test/file", response_model=StatisticalTestResult)
async def run_file_independent_t_test(request: Request) -> StatisticalTestResult:
    """Run Welch independent t-test for one numeric column across two groups."""
    return await _run_uploaded_csv_analysis(
        request,
        lambda form, file_path, filename: ProfilingService().run_csv_independent_t_test(
            file_path,
            filename,
            _required_form_text(form, "value_column"),
            _required_form_text(form, "group_column"),
            _form_float(form, "alpha", 0.05),
        ),
    )


@router.post("/analysis/chi-square-independence/file", response_model=StatisticalTestResult)
async def run_file_chi_square_independence(request: Request) -> StatisticalTestResult:
    """Run chi-square independence test for two categorical CSV columns."""
    return await _run_uploaded_csv_analysis(
        request,
        lambda form, file_path, filename: ProfilingService().run_csv_chi_square_independence(
            file_path,
            filename,
            _required_form_text(form, "x_column"),
            _required_form_text(form, "y_column"),
            _form_float(form, "alpha", 0.05),
        ),
    )


@router.post("/analysis/one-way-anova/file", response_model=StatisticalTestResult)
async def run_file_one_way_anova(request: Request) -> StatisticalTestResult:
    """Run one-way ANOVA for one numeric column across groups."""
    return await _run_uploaded_csv_analysis(
        request,
        lambda form, file_path, filename: ProfilingService().run_csv_one_way_anova(
            file_path,
            filename,
            _required_form_text(form, "value_column"),
            _required_form_text(form, "group_column"),
            _form_float(form, "alpha", 0.05),
        ),
    )


@router.post("/analysis/statistical-tests/file", response_model=StatisticalTestBatchResult)
async def run_file_statistical_tests(request: Request) -> StatisticalTestBatchResult:
    """Upload a CSV file and run multiple selected analyst statistical tests."""
    return await _run_uploaded_csv_analysis(
        request,
        lambda form, file_path, filename: ProfilingService().run_csv_statistical_tests(
            file_path,
            filename,
            _parse_test_specs(_required_form_text(form, "tests")),
        ),
    )


@router.post("/analysis/statistical-test/database", response_model=StatisticalTestResult)
async def run_database_statistical_test(request: DatabaseStatisticalTestRequest) -> StatisticalTestResult:
    """Run one analyst statistical test against a database table."""
    try:
        return ProfilingService().run_database_statistical_test(request)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
