"""Schemas for the data workspace: imported tables, SQL, notebooks and the assistant.

Kept apart from schemas.py, which describes the profiling report. These describe
the interactive surface around it — the tables an analyst loads, the queries they
run against them and the notebooks they keep.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

UserId = Field(default="anonymous", min_length=1, max_length=128)
WorkspaceId = Field(default="ws-unclassified", min_length=1, max_length=64)


class DatasetColumn(BaseModel):
    name: str
    type: str
    kind: Literal["numeric", "text", "date", "boolean", "other"] = "other"


class Dataset(BaseModel):
    id: str
    user_id: str
    workspace_id: str
    folder_id: str | None = None
    name: str
    table_name: str
    source_type: str = Field(
        description="file | url | s3 | gcs | huggingface | google_sheets | database | sample | query | sql"
    )
    source_label: str = ""
    source_meta: dict[str, Any] = Field(default_factory=dict)
    row_count: int = 0
    column_count: int = 0
    size_bytes: int = 0
    columns: list[DatasetColumn] = Field(default_factory=list)
    created_at: str
    updated_at: str


class DatasetUpdateRequest(BaseModel):
    user_id: str = UserId
    name: str | None = Field(default=None, min_length=1, max_length=128)
    folder_id: str | None = None


class DatasetRows(BaseModel):
    dataset_id: str
    columns: list[DatasetColumn]
    rows: list[list[Any]]
    total_rows: int
    offset: int
    limit: int


class HistogramBin(BaseModel):
    start: float | str
    end: float | str
    count: int


class FrequentValue(BaseModel):
    value: Any
    count: int
    percentage: float


class ColumnHeaderStats(BaseModel):
    name: str
    type: str
    kind: str
    unique_count: int = 0
    null_count: int = 0
    mean: float | None = None
    histogram: list[HistogramBin] = Field(default_factory=list)
    top_values: list[FrequentValue] = Field(default_factory=list)


class ColumnInspection(ColumnHeaderStats):
    null_percentage: float = 0
    cardinality: float = 0
    min: Any = None
    max: Any = None
    median: float | None = None
    std: float | None = None
    q1: float | None = None
    q3: float | None = None
    outliers: int | None = None
    avg_length: float | None = None
    min_length: int | None = None
    max_length: int | None = None
    empty_strings: int | None = None
    min_date: str | None = None
    max_date: str | None = None
    date_range_days: int | None = None
    true_count: int | None = None
    false_count: int | None = None
    suggested_queries: list[dict[str, str]] = Field(default_factory=list)


class DataProblem(BaseModel):
    id: str
    type: Literal["nulls", "duplicates", "type_issue", "whitespace", "constant", "outliers", "empty_strings"]
    severity: Literal["low", "medium", "high"]
    column: str | None = None
    title: str
    detail: str
    count: int = 0
    examples: list[str] = Field(default_factory=list)
    fix_sql: str | None = None


class HealthScore(BaseModel):
    score: int
    completeness: int
    uniqueness: int
    consistency: int


class DatasetInspection(BaseModel):
    dataset_id: str
    table_name: str
    row_count: int
    column_count: int
    size_bytes: int
    missing_cells: int
    duplicate_rows: int
    health: HealthScore
    type_counts: dict[str, int]
    columns: list[ColumnInspection]
    problems: list[DataProblem]


class RemoteImportRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    folder_id: str | None = None
    provider: Literal["url", "s3", "gcs", "huggingface", "google_sheets"]
    url: str = Field(default="", max_length=2048)
    dataset: str = Field(default="", max_length=256, description="HuggingFace dataset id, e.g. org/name")
    config: str | None = Field(default=None, max_length=128)
    split: str | None = Field(default=None, max_length=128)
    name: str | None = Field(default=None, max_length=128)


class DatabaseImportRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    folder_id: str | None = None
    connection_id: str
    password: str | None = None
    access_token: str | None = None
    schema_name: str | None = None
    table_name: str | None = None
    query: str | None = Field(default=None, max_length=50_000)
    limit: int = Field(default=100_000, ge=1, le=1_000_000)
    name: str | None = Field(default=None, max_length=128)


class SampleImportRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    folder_id: str | None = None
    sample_id: str


class SampleDataset(BaseModel):
    id: str
    name: str
    description: str
    file_name: str
    size_bytes: int


class QueryRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    sql: str = Field(..., min_length=1, max_length=100_000)
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=1000, ge=1, le=100_000)
    source: Literal["editor", "assistant", "notebook"] = "editor"
    record_history: bool = True


class QueryResult(BaseModel):
    columns: list[DatasetColumn]
    rows: list[list[Any]]
    total_rows: int
    offset: int
    limit: int
    elapsed_ms: int
    statement_type: str
    statements_executed: int = 1
    message: str | None = None
    tables_changed: bool = False


class SaveQueryAsTableRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    folder_id: str | None = None
    sql: str = Field(..., min_length=1, max_length=100_000)
    name: str = Field(..., min_length=1, max_length=128)


class QueryExportRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    sql: str = Field(..., min_length=1, max_length=100_000)
    format: Literal["csv", "json", "parquet"] = "csv"


class QueryHistoryEntry(BaseModel):
    id: str
    user_id: str
    workspace_id: str
    sql: str
    status: Literal["success", "error"]
    error: str | None = None
    row_count: int = 0
    elapsed_ms: int = 0
    source: str = "editor"
    created_at: str


class SavedQuery(BaseModel):
    id: str
    user_id: str
    workspace_id: str
    folder_id: str | None = None
    name: str
    sql: str
    created_at: str
    updated_at: str


class SavedQueryRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    folder_id: str | None = None
    name: str = Field(..., min_length=1, max_length=128)
    sql: str = Field(..., min_length=1, max_length=100_000)


class NotebookCell(BaseModel):
    id: str
    type: Literal["code", "markdown"] = "code"
    source: str = ""
    outputs: list[dict[str, Any]] = Field(default_factory=list)
    execution_count: int | None = None


class Notebook(BaseModel):
    id: str
    user_id: str
    workspace_id: str
    folder_id: str | None = None
    name: str
    cells: list[NotebookCell] = Field(default_factory=list)
    created_at: str
    updated_at: str


class NotebookSummary(BaseModel):
    id: str
    workspace_id: str
    folder_id: str | None = None
    name: str
    cell_count: int = 0
    updated_at: str


class NotebookSaveRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    folder_id: str | None = None
    name: str = Field(..., min_length=1, max_length=128)
    cells: list[NotebookCell] = Field(default_factory=list, max_length=500)


class WorkspaceDataTree(BaseModel):
    datasets: list[Dataset]
    saved_queries: list[SavedQuery]
    notebooks: list[NotebookSummary]


class AssistantLLMOptions(BaseModel):
    provider: Literal["default", "openai", "deepseek", "ollama", "custom"] = "default"
    model: str | None = Field(default=None, max_length=128)
    api_key: str | None = Field(default=None, max_length=512)
    base_url: str | None = Field(default=None, max_length=512)


class AssistantTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=40_000)


class AssistantRequest(BaseModel):
    user_id: str = UserId
    workspace_id: str = WorkspaceId
    message: str = Field(..., min_length=1, max_length=8_000)
    history: list[AssistantTurn] = Field(default_factory=list, max_length=40)
    dataset_ids: list[str] = Field(default_factory=list, max_length=20)
    active_dataset_id: str | None = None
    explain_results: bool = True
    llm: AssistantLLMOptions = Field(default_factory=AssistantLLMOptions)


class AssistantQuery(BaseModel):
    sql: str
    title: str | None = None
    primary: bool = False
    result: QueryResult | None = None
    error: str | None = None
    blocked: bool = False


class AssistantResponse(BaseModel):
    reply: str
    summary: str | None = None
    queries: list[AssistantQuery] = Field(default_factory=list)
    mode: Literal["llm", "builtin"]
    provider: str
    model: str
    notice: str | None = None


class AssistantStatus(BaseModel):
    configured: bool
    provider: str
    model: str
    providers: list[dict[str, Any]]
