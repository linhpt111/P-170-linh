"""Pydantic request and response schemas for API endpoints."""

from pydantic import BaseModel, ConfigDict, Field


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=5000, description="Message from user")
    conversation_id: str | None = Field(default=None, description="Existing conversation identifier")
    user_id: str = Field(default="anonymous", min_length=1, max_length=128, description="User identifier")
    run_id: str | None = Field(default=None, description="Optional profiling run context")


class ChatResponse(BaseModel):
    response: str = Field(..., description="Agent response")
    analysis: str = Field(default="", description="Internal analysis summary")
    conversation_id: str = Field(..., description="Conversation identifier")
    run_id: str = Field(..., description="Agent run created for this chat turn")


class ConversationCreateRequest(BaseModel):
    user_id: str = Field(default="anonymous", min_length=1, max_length=128)
    workspace_id: str = Field(default="ws-unclassified", min_length=1, max_length=64)
    title: str = Field(default="New conversation", min_length=1, max_length=160)


class Conversation(BaseModel):
    id: str
    user_id: str
    workspace_id: str = Field(default="ws-unclassified")
    title: str
    created_at: str
    updated_at: str
    message_count: int = Field(default=0, ge=0)
    metadata: dict[str, object] = Field(default_factory=dict)


class ChatMessage(BaseModel):
    id: str
    conversation_id: str
    role: str = Field(..., pattern="^(user|agent|system)$")
    content: str
    run_id: str | None = None
    created_at: str
    metadata: dict[str, object] = Field(default_factory=dict)


class AgentToolDefinition(BaseModel):
    name: str = Field(..., description="Tool name used in agent traces")
    description: str = Field(..., description="Tool responsibility")
    input_schema: dict[str, object] = Field(default_factory=dict, description="Human-readable input schema")
    output_schema: dict[str, object] = Field(default_factory=dict, description="Human-readable output schema")


class AgentRunSummary(BaseModel):
    run_id: str = Field(..., description="Agent run identifier")
    trace_id: str = Field(..., description="Trace identifier for observability")
    status: str = Field(..., description="Run status")
    metrics: dict[str, object | None] = Field(default_factory=dict, description="Run-level governance metrics")


class AgentWorkflowStatus(BaseModel):
    run_id: str = Field(..., description="Agent run identifier")
    status: str = Field(..., description="Workflow status")
    current_step: str = Field(..., description="Last completed workflow step")
    steps: list[str] = Field(default_factory=list, description="Workflow steps")
    safe_summary: str = Field(..., description="User-safe agent reasoning summary")


class AgentRun(BaseModel):
    run_id: str = Field(..., description="Agent run identifier")
    source_name: str = Field(..., description="Profiled source")
    source_type: str = Field(..., description="Source type")
    status: str = Field(..., description="Run status")
    started_at: str = Field(..., description="Run start timestamp")
    updated_at: str = Field(..., description="Last update timestamp")
    metrics: dict[str, object | None] = Field(default_factory=dict, description="Run metrics")


class AgentTraceEvent(BaseModel):
    run_id: str = Field(..., description="Agent run identifier")
    trace_id: str = Field(..., description="Trace identifier")
    span_id: str = Field(..., description="Span identifier")
    parent_span_id: str | None = Field(default=None, description="Parent span identifier")
    event_type: str = Field(..., description="Event type")
    component: str = Field(..., description="Backend component")
    tool_name: str | None = Field(default=None, description="Tool name")
    input_summary: str = Field(..., description="PII-safe input summary")
    output_summary: str = Field(default="", description="PII-safe output summary")
    status: str = Field(..., description="Event status")
    started_at: str = Field(..., description="Event start timestamp")
    ended_at: str = Field(..., description="Event end timestamp")
    duration_ms: int = Field(default=0, ge=0, description="Duration in milliseconds")
    error_message: str | None = Field(default=None, description="PII-safe error message")
    metadata: dict[str, object] = Field(default_factory=dict, description="PII-safe metadata")


class HitlRecord(BaseModel):
    id: str = Field(..., description="HITL record identifier")
    run_id: str = Field(..., description="Agent run identifier")
    type: str = Field(..., description="Decision type")
    severity: str = Field(..., description="Decision severity")
    source: str = Field(..., description="Source name")
    table: str | None = Field(default=None, description="Table, file, or object")
    columns: list[str] = Field(default_factory=list, description="Related columns")
    evidence: str = Field(..., description="PII-safe evidence")
    proposed_action: str = Field(..., description="Suggested reviewer action")
    status: str = Field(default="pending", description="pending, approved, or rejected")
    reviewer: str | None = Field(default=None, description="Reviewer name")
    reviewed_at: str | None = Field(default=None, description="Review timestamp")
    comment: str | None = Field(default=None, description="Reviewer comment")


class HitlDecisionRequest(BaseModel):
    reviewer: str = Field(default="analyst", description="Reviewer name")
    comment: str | None = Field(default=None, description="Reviewer comment")


class ReportCommentCreateRequest(BaseModel):
    user_id: str = Field(default="anonymous", min_length=1, max_length=128, description="Comment author user id")
    author_name: str = Field(default="Analyst", min_length=1, max_length=128, description="Display name")
    comment: str = Field(..., min_length=1, max_length=2000, description="PII-safe report comment")
    column: str | None = Field(default=None, max_length=256, description="Optional related column")


class ReportComment(BaseModel):
    id: str = Field(..., description="Comment identifier")
    run_id: str = Field(..., description="Profile report run identifier")
    user_id: str = Field(..., description="Comment author user id")
    author_name: str = Field(..., description="Display name")
    comment: str = Field(..., description="PII-safe report comment")
    column: str | None = Field(default=None, description="Optional related column")
    created_at: str = Field(..., description="Comment timestamp")


class UserWorkspace(BaseModel):
    user_id: str = Field(..., description="Workspace owner user id")
    display_name: str = Field(default="Analyst", description="Display name")
    role: str = Field(default="data_analyst", description="User role")
    created_at: str = Field(..., description="Workspace creation timestamp")
    updated_at: str = Field(..., description="Workspace update timestamp")
    metadata: dict[str, object] = Field(default_factory=dict, description="User-scoped workspace metadata")


class UserWorkspaceUpdateRequest(BaseModel):
    display_name: str = Field(default="Analyst", min_length=1, max_length=128)
    role: str = Field(default="data_analyst", min_length=1, max_length=64)
    metadata: dict[str, object] = Field(default_factory=dict)


class Workspace(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=128)
    description: str = Field(default="", max_length=500)
    color: str = Field(default="blue", pattern="^(blue|teal|violet|amber|rose|slate)$")
    is_default: bool = False
    created_at: str
    updated_at: str


class WorkspaceSummary(Workspace):
    report_count: int = Field(default=0, ge=0)
    source_count: int = Field(default=0, ge=0)
    warning_count: int = Field(default=0, ge=0)
    critical_count: int = Field(default=0, ge=0)
    hitl_pending_count: int = Field(default=0, ge=0)
    last_activity_at: str | None = None


class WorkspaceCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    description: str = Field(default="", max_length=500)
    color: str = Field(default="blue", pattern="^(blue|teal|violet|amber|rose|slate)$")


class WorkspaceUpdateRequest(WorkspaceCreateRequest):
    pass


class WorkspaceFolder(BaseModel):
    id: str
    workspace_id: str
    name: str
    is_default: bool = False
    report_count: int = Field(default=0, ge=0)
    artifact_count: int = Field(default=0, ge=0)
    created_at: str
    updated_at: str


class WorkspaceFolderCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)


class WorkspaceFolderUpdateRequest(WorkspaceFolderCreateRequest):
    pass


class WorkspaceArtifact(BaseModel):
    id: str
    workspace_id: str
    folder_id: str | None = None
    user_id: str = "anonymous"
    kind: str = Field(..., pattern="^(pdf_report|statistical_test)$")
    name: str
    source_name: str | None = None
    run_id: str | None = None
    mime_type: str = "application/json"
    size: int = Field(default=0, ge=0)
    file_path: str | None = Field(default=None, exclude=True)
    created_at: str


class WorkspaceArtifactDetail(WorkspaceArtifact):
    payload: dict[str, object] | None = None


class WorkspaceAssignRequest(BaseModel):
    workspace_id: str = Field(..., min_length=1, max_length=64)


class FolderAssignRequest(BaseModel):
    folder_id: str = Field(..., min_length=1, max_length=128)


class StatisticalTestSaveRequest(BaseModel):
    workspace_id: str = Field(..., min_length=1, max_length=64)
    folder_id: str | None = Field(default=None, max_length=128)
    user_id: str = Field(default="anonymous", min_length=1, max_length=128)
    name: str = Field(default="", max_length=256)
    result: "StatisticalTestResult"


class ReportPdfExportRequest(BaseModel):
    workspace_id: str | None = Field(default=None, max_length=64)
    folder_id: str | None = Field(default=None, max_length=128)
    user_id: str = Field(default="anonymous", min_length=1, max_length=128)


class KnowledgeDocument(BaseModel):
    id: str = Field(..., description="Document identifier")
    user_id: str = Field(..., description="Document owner user id")
    name: str = Field(..., description="Original file name")
    content_type: str = Field(default="application/octet-stream", description="Uploaded content type")
    size: int = Field(default=0, ge=0, description="Uploaded file size")
    status: str = Field(..., description="ingested or metadata_only")
    extracted_text: str = Field(default="", description="PII-masked extracted text preview")
    summary: str = Field(default="", description="Short extracted summary")
    created_at: str = Field(..., description="Ingestion timestamp")


class KnowledgeSearchResult(BaseModel):
    document_id: str
    document_name: str
    score: float = Field(default=0, ge=0)
    excerpt: str = Field(default="")


class ProfilingPlanGenerateRequest(BaseModel):
    user_id: str = Field(default="anonymous", min_length=1, max_length=128)
    source_name: str | None = Field(default=None, description="Selected source name")
    columns: list[str] = Field(default_factory=list, description="Selected column names")
    selected_sections: list[str] = Field(default_factory=list, description="Currently selected profiling sections")
    custom_requirements: str = Field(default="", max_length=5000, description="User-defined report requirements")
    document_ids: list[str] = Field(default_factory=list, description="Optional uploaded requirement documents")


class ProfilingPlanItem(BaseModel):
    id: str = Field(..., description="Plan item id")
    label: str = Field(..., description="Human-readable action")
    reason: str = Field(..., description="Why this item is recommended")
    section: str | None = Field(default=None, description="Profiling section affected")
    requires_confirmation: bool = Field(default=False)


class ProfilingPlan(BaseModel):
    id: str = Field(..., description="Plan identifier")
    user_id: str = Field(..., description="Plan owner")
    source_name: str | None = None
    selected_sections: list[str] = Field(default_factory=list)
    custom_requirements: str = ""
    items: list[ProfilingPlanItem] = Field(default_factory=list)
    clarification_questions: list[str] = Field(default_factory=list)
    confirmed: bool = Field(default=False)
    created_at: str
    updated_at: str


class ProfilingPlanConfirmRequest(BaseModel):
    user_id: str = Field(default="anonymous", min_length=1, max_length=128)
    confirmed_items: list[str] = Field(default_factory=list)
    answers: dict[str, str] = Field(default_factory=dict)


class UserRuleCreateRequest(BaseModel):
    user_id: str = Field(default="anonymous", min_length=1, max_length=128)
    source_name: str | None = None
    column: str | None = None
    rule_type: str = Field(..., min_length=1, max_length=128)
    description: str = Field(..., min_length=1, max_length=1000)
    evidence: str = Field(default="", max_length=1000)


class UserRule(BaseModel):
    id: str
    user_id: str
    source_name: str | None = None
    column: str | None = None
    rule_type: str
    description: str
    evidence: str = ""
    created_at: str


class DatabaseConnectionConfig(BaseModel):
    type: str = Field(..., pattern="^(sql_server|postgresql)$", description="Database type")
    host: str = Field(..., description="Database host or server")
    database: str = Field(
        default="",
        description="Database name; leave blank to use the login default database when supported",
    )
    username: str | None = Field(default=None, description="Database username")
    password: str | None = Field(default=None, description="Database password")
    port: int = Field(default=1433, ge=1, le=65535, description="Database port")
    driver: str | None = Field(default=None, description="Optional SQL Server ODBC driver")
    auth_type: str = Field(
        default="username_password",
        pattern=(
            "^(username_password|azure_ad_token|aws_iam|gcp_service_account|"
            "client_certificate)$"
        ),
        description="Database authentication strategy",
    )
    access_token: str | None = Field(default=None, description="Pre-generated cloud access token")
    aws_region: str | None = Field(default=None, description="AWS region for IAM database auth")
    gcp_service_account_file: str | None = Field(
        default=None,
        description="Path to GCP service account JSON for Cloud SQL IAM auth",
    )
    ssl_mode: str | None = Field(default=None, description="PostgreSQL SSL mode")
    ssl_cert_path: str | None = Field(default=None, description="Client certificate path")
    ssl_key_path: str | None = Field(default=None, description="Client private key path")
    ssl_root_cert_path: str | None = Field(default=None, description="Root CA certificate path")
    encrypt: bool = Field(default=True, description="SQL Server encryption flag")
    trust_server_certificate: bool = Field(
        default=False,
        description="SQL Server TrustServerCertificate flag",
    )


class DatabaseTableRequest(BaseModel):
    connection: DatabaseConnectionConfig = Field(..., description="Database connection config")
    schema_name: str | None = Field(default=None, description="Schema name")
    table_name: str = Field(..., description="Table name")


class DatabasePreviewRequest(DatabaseTableRequest):
    limit: int = Field(default=20, ge=1, le=100, description="Preview row limit")


class DatabaseQueryRequest(BaseModel):
    connection: DatabaseConnectionConfig = Field(..., description="Database connection config")
    query: str = Field(..., min_length=1, description="Read-only SELECT query to preview or profile")
    limit: int = Field(default=50, ge=1, le=100, description="Preview row limit")


class DatabaseProfileSectionsRequest(DatabaseTableRequest):
    sections: list[str] = Field(..., description="Profile sections to return")


class DatabaseStatisticalTestRequest(DatabaseTableRequest):
    test_type: str = Field(..., description="Statistical test type")
    x_column: str | None = Field(default=None, description="X column for pairwise tests")
    y_column: str | None = Field(default=None, description="Y column for pairwise tests")
    value_column: str | None = Field(default=None, description="Numeric value column for grouped tests")
    group_column: str | None = Field(default=None, description="Group column for grouped tests")
    alpha: float = Field(default=0.05, description="Significance threshold")


class DatabaseConnectionStatus(BaseModel):
    status: str = Field(..., description="Connection status")
    database_type: str = Field(..., description="Database type")
    database: str = Field(..., description="Database name")


class DatabaseTableInfo(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    schema_name: str = Field(..., alias="schema", description="Schema name")
    table: str = Field(..., description="Table name")


class DatabaseTablesResult(BaseModel):
    source_type: str = Field(..., description="Database type")
    database: str = Field(..., description="Database name")
    tables: list[DatabaseTableInfo] = Field(default_factory=list, description="Available tables")


class DatabasePlanGenerateRequest(BaseModel):
    user_id: str = Field(default="anonymous", min_length=1, max_length=128)
    tables: list[DatabaseTableInfo] = Field(default_factory=list, description="Tables available from the connected database")
    custom_requirements: str = Field(default="", max_length=5000, description="User-defined report requirements")
    document_ids: list[str] = Field(default_factory=list, description="Optional uploaded requirement documents")
    max_tables: int = Field(default=3, ge=1, le=10, description="Maximum number of tables to recommend")


class DatabasePlanTableRecommendation(BaseModel):
    schema_name: str = Field(..., description="Schema name")
    table_name: str = Field(..., description="Table name")
    score: float = Field(default=0, ge=0, description="Requirement match score")
    reason: str = Field(default="", description="Why this table was selected")
    matched_terms: list[str] = Field(default_factory=list, description="Terms matched from requirements/docs")


class DatabasePlanRecommendation(BaseModel):
    recommended_tables: list[DatabasePlanTableRecommendation] = Field(default_factory=list)
    questions: list[str] = Field(default_factory=list)
    evidence: list[str] = Field(default_factory=list)


class DatabasePreviewResult(BaseModel):
    source_type: str = Field(..., description="Database type")
    schema_name: str | None = Field(default=None, description="Schema name")
    table_name: str = Field(..., description="Table name")
    rows: list[dict[str, object | None]] = Field(default_factory=list, description="Preview rows")


class DatabaseQueryPreviewResult(BaseModel):
    source_type: str = Field(..., description="Database type")
    query: str = Field(..., description="Previewed SELECT query")
    row_count: int = Field(default=0, ge=0, description="Number of preview rows")
    column_count: int = Field(default=0, ge=0, description="Number of preview columns")
    columns: list["ProfileSchemaColumn"] = Field(default_factory=list, description="Query result columns")
    rows: list[dict[str, object | None]] = Field(default_factory=list, description="Preview rows")


class FilePreviewResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name")
    source_type: str = Field(default="file", description="Source type")
    rows: list[dict[str, object | None]] = Field(default_factory=list, description="Preview rows")


class TopValue(BaseModel):
    value: object | None = Field(default=None, description="Observed column value")
    count: int = Field(..., ge=0, description="Number of occurrences")


class RegexPattern(BaseModel):
    name: str = Field(..., description="Detected pattern name")
    match_count: int = Field(..., ge=0, description="Number of sampled values matching the pattern")
    sample_size: int = Field(..., ge=0, description="Number of values checked")
    confidence: float = Field(..., ge=0, le=1, description="Match ratio in the checked sample")


class PiiDetection(BaseModel):
    pii_type: str = Field(..., description="Detected PII category")
    confidence: float = Field(..., ge=0, le=1, description="Rule-based confidence score")
    reason: str = Field(..., description="Why this column was flagged")


class OutlierProfile(BaseModel):
    method: str = Field(default="iqr", description="Outlier detection method")
    lower_bound: float | None = Field(default=None, description="Lower outlier threshold")
    upper_bound: float | None = Field(default=None, description="Upper outlier threshold")
    outlier_count: int = Field(default=0, ge=0, description="Number of detected outlier values")
    outlier_ratio: float = Field(default=0, ge=0, description="Outlier count divided by row count")


class ColumnProfile(BaseModel):
    name: str = Field(..., description="Column name")
    data_type: str = Field(..., description="DuckDB-inferred data type")
    null_count: int = Field(..., ge=0, description="Number of null values")
    distinct_count: int = Field(..., ge=0, description="Number of distinct values")
    null_ratio: float = Field(default=0, ge=0, le=1, description="Null count divided by row count")
    distinct_ratio: float = Field(default=0, ge=0, description="Distinct count divided by row count")
    min: object | None = Field(default=None, description="Minimum value when applicable")
    max: object | None = Field(default=None, description="Maximum value when applicable")
    avg: float | None = Field(default=None, description="Average value for numeric columns")
    stddev: float | None = Field(default=None, description="Sample standard deviation for numeric columns")
    median: float | None = Field(default=None, description="Median value for numeric columns")
    p25: float | None = Field(default=None, description="25th percentile for numeric columns")
    p75: float | None = Field(default=None, description="75th percentile for numeric columns")
    outlier: OutlierProfile | None = Field(default=None, description="IQR-based outlier summary")
    regex_patterns: list[RegexPattern] = Field(default_factory=list, description="Detected value patterns")
    pii_detection: list[PiiDetection] = Field(default_factory=list, description="Rule-based PII flags")
    sample_values: list[object | None] = Field(default_factory=list, description="Example values")
    top_values: list[TopValue] = Field(default_factory=list, description="Most frequent values")


class ProfileFinding(BaseModel):
    severity: str = Field(..., description="Finding severity: info, warning, or critical")
    column: str | None = Field(default=None, description="Related column when available")
    message: str = Field(..., description="Human-readable finding")


class CorrelationProfile(BaseModel):
    left_column: str = Field(..., description="First numeric column")
    right_column: str = Field(..., description="Second numeric column")
    coefficient: float = Field(..., ge=-1, le=1, description="Pearson correlation coefficient")
    strength: str = Field(..., description="Correlation strength bucket")


class InferredRelationship(BaseModel):
    left_source: str = Field(..., description="Left file, sheet, or table")
    left_column: str = Field(..., description="Left column")
    right_source: str = Field(..., description="Right file, sheet, or table")
    right_column: str = Field(..., description="Right column")
    relationship_type: str = Field(..., description="Inferred relationship type")
    confidence: float = Field(..., ge=0, le=1, description="Rule-based confidence")
    evidence: str = Field(..., description="Why this relationship was inferred")
    hitl_required: bool = Field(default=True, description="Human confirmation required")


class ProfileSchemaColumn(BaseModel):
    name: str = Field(..., description="Column name")
    data_type: str = Field(..., description="DuckDB-inferred data type")


class ProfileSchemaResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name or source name")
    source_type: str = Field(..., description="Source type")
    row_count: int = Field(..., ge=0, description="Number of rows")
    column_count: int = Field(..., ge=0, description="Number of columns")
    columns: list[ProfileSchemaColumn] = Field(default_factory=list, description="Schema columns")


class ProfileColumnsResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name or source name")
    source_type: str = Field(..., description="Source type")
    row_count: int = Field(..., ge=0, description="Number of rows")
    column_count: int = Field(..., ge=0, description="Number of columns")
    columns: list[ColumnProfile] = Field(default_factory=list, description="Column profiles")


class ProfileCorrelationsResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name or source name")
    source_type: str = Field(..., description="Source type")
    correlations: list[CorrelationProfile] = Field(
        default_factory=list,
        description="Pairwise correlations between non-ID numeric columns",
    )


class ProfileFindingsResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name or source name")
    source_type: str = Field(..., description="Source type")
    findings: list[ProfileFinding] = Field(default_factory=list, description="Automatic findings")


class ProfileMetadata(BaseModel):
    engine: str = Field(default="duckdb", description="Profiling execution engine")
    profile_mode: str = Field(default="full", description="Profiling mode")
    sampled: bool = Field(default=False, description="Whether profiling used sampled rows")
    sample_size: int | None = Field(default=None, description="Sample size when sampled is true")
    generated_at: str = Field(..., description="ISO timestamp when profiling finished")
    profiling_version: str = Field(default="0.1.0", description="Profiling implementation version")
    outlier_method: str = Field(default="iqr", description="Outlier detection method")
    correlation_method: str = Field(default="pearson", description="Correlation method")
    hitl_required: bool = Field(default=True, description="Whether key/semantic claims need user confirmation")


class ProfileSource(BaseModel):
    name: str = Field(..., description="Uploaded file name or source name")
    type: str = Field(..., description="Source type")


class DatasetSummary(BaseModel):
    row_count: int = Field(..., ge=0, description="Number of rows")
    column_count: int = Field(..., ge=0, description="Number of columns")


class ProfileRelationships(BaseModel):
    correlations: list[CorrelationProfile] = Field(
        default_factory=list,
        description="Pairwise correlations between non-ID continuous numeric columns",
    )
    inferred_relationships: list[InferredRelationship] = Field(
        default_factory=list,
        description="Candidate relationships between files/sheets/tables",
    )


class QualitySummary(BaseModel):
    critical_count: int = Field(default=0, ge=0, description="Number of critical findings")
    warning_count: int = Field(default=0, ge=0, description="Number of warning findings")
    info_count: int = Field(default=0, ge=0, description="Number of info findings")


class PiiMaskingPolicy(BaseModel):
    """How one column's values must be treated everywhere the platform shows them."""

    column: str = Field(..., min_length=1, max_length=256, description="Column name")
    is_pii: bool = Field(default=True, description="Whether the column is treated as sensitive")
    pii_type: str | None = Field(default=None, description="PII category such as email or phone")
    confidence: float = Field(default=0, ge=0, le=1, description="Detection confidence")
    masking: str = Field(
        default="partial",
        pattern="^(none|partial|full|redact|hash|tokenize)$",
        description="Masking behaviour applied to displayed and processed values",
    )
    decided_by: str = Field(
        default="auto",
        pattern="^(auto|user|agent)$",
        description="Who set this policy",
    )
    reason: str = Field(default="", max_length=500, description="Why the column was classified this way")


class PiiColumnAssessment(BaseModel):
    """A detected column plus the masking the platform recommends for it."""

    column: str
    data_type: str = ""
    is_pii: bool = False
    pii_type: str | None = None
    confidence: float = Field(default=0, ge=0, le=1)
    detections: list[PiiDetection] = Field(default_factory=list)
    recommended_masking: str = Field(default="none")
    sample_values: list[object | None] = Field(default_factory=list, description="Already-masked example values")
    reason: str = ""


class PiiDetectionResult(BaseModel):
    source_name: str
    source_type: str = "file"
    columns: list[PiiColumnAssessment] = Field(default_factory=list)
    pii_column_count: int = Field(default=0, ge=0)


class PiiMaskPreviewRequest(BaseModel):
    policies: list[PiiMaskingPolicy] = Field(default_factory=list)
    rows: list[dict[str, object | None]] = Field(default_factory=list, max_length=200)


class PiiMaskPreviewSample(BaseModel):
    column: str
    original: str
    masked: str
    masking: str


class PiiMaskPreviewResult(BaseModel):
    rows: list[dict[str, object | None]] = Field(default_factory=list)
    samples: list[PiiMaskPreviewSample] = Field(default_factory=list)
    masked_columns: list[str] = Field(default_factory=list)


class PiiSummary(BaseModel):
    """Report-facing roll-up of what was detected and what was hidden."""

    detected_columns: list[str] = Field(default_factory=list)
    masked_columns: list[str] = Field(default_factory=list)
    unmasked_pii_columns: list[str] = Field(default_factory=list)
    masked_value_count: int = Field(default=0, ge=0)
    policies: list[PiiMaskingPolicy] = Field(default_factory=list)
    masking_enabled: bool = Field(default=True)


class DataQualityRule(BaseModel):
    """One declarative check evaluated against the profiled source."""

    id: str = Field(default="", max_length=64)
    rule_type: str = Field(
        ...,
        pattern=(
            "^(not_null|unique|accepted_values|range|regex|max_null_ratio"
            "|min_row_count|no_duplicate_rows|type_consistency|freshness|max_length)$"
        ),
        description="Rule family",
    )
    column: str | None = Field(default=None, max_length=256)
    params: dict[str, object] = Field(default_factory=dict, description="Rule parameters")
    severity: str = Field(default="warning", pattern="^(info|warning|critical)$")
    description: str = Field(default="", max_length=500)
    enabled: bool = True


class ValidationResult(BaseModel):
    rule_id: str = ""
    rule_type: str
    column: str | None = None
    status: str = Field(..., pattern="^(passed|failed|skipped|error)$")
    severity: str = Field(default="warning")
    expected: str = ""
    observed: str = ""
    message: str = ""


class ValidationSummary(BaseModel):
    total: int = Field(default=0, ge=0)
    passed: int = Field(default=0, ge=0)
    failed: int = Field(default=0, ge=0)
    skipped: int = Field(default=0, ge=0)
    errored: int = Field(default=0, ge=0)


class CleaningRecommendation(BaseModel):
    """A suggested fix. The platform never applies these to the source by itself."""

    id: str = ""
    column: str | None = None
    issue: str
    action: str
    rationale: str = ""
    severity: str = Field(default="warning")
    sql_hint: str = ""
    applied: bool = Field(default=False, description="Always false: cleaning stays a recommendation")


class AgentInsight(BaseModel):
    title: str
    detail: str
    category: str = Field(default="observation")
    columns: list[str] = Field(default_factory=list)


class ProfilingOptions(BaseModel):
    """Advanced knobs that change how metrics are computed."""

    sampling_enabled: bool = False
    sample_size: int = Field(default=10000, ge=100, le=5_000_000)
    null_warning_threshold: float = Field(default=0.1, ge=0, le=1)
    outlier_method: str = Field(default="iqr", pattern="^(iqr|none)$")
    correlation_enabled: bool = True
    top_values_limit: int = Field(default=5, ge=1, le=50)
    pattern_detection: bool = True


class ProfilingRunConfig(BaseModel):
    """The one configuration object both upload and database profiling consume."""

    columns: list[str] = Field(default_factory=list, description="Columns to profile; empty means all")
    metrics: list[str] = Field(default_factory=list, description="Column metrics; empty means the planner default")
    sections: list[str] = Field(
        default_factory=lambda: ["schema", "columns", "correlations", "findings"],
        description="Report sections to keep",
    )
    rules: list[DataQualityRule] = Field(default_factory=list)
    tests: list["StatisticalTestSpec"] = Field(default_factory=list)
    pii_policies: list[PiiMaskingPolicy] = Field(default_factory=list)
    pii_detection_enabled: bool = True
    pii_masking_enabled: bool = True
    options: ProfilingOptions = Field(default_factory=ProfilingOptions)


class ProfilingScopeTarget(BaseModel):
    """One file, sheet, table, or query inside a run."""

    kind: str = Field(..., pattern="^(file|excel_sheet|table|query)$")
    name: str = Field(..., max_length=512)
    schema_name: str | None = None
    table_name: str | None = None
    query: str | None = None
    config: ProfilingRunConfig | None = None


class DatabaseRunRequest(BaseModel):
    """Profile one or more database targets in a single call."""

    connection: "DatabaseConnectionConfig | None" = None
    connection_id: str | None = Field(default=None, description="Saved connection to reuse")
    password: str | None = Field(default=None, description="Secret when the saved connection stores none")
    targets: list[ProfilingScopeTarget] = Field(default_factory=list)
    config: ProfilingRunConfig = Field(default_factory=ProfilingRunConfig)
    user_id: str = Field(default="anonymous", max_length=128)
    workspace_id: str = Field(default="ws-unclassified", max_length=64)


class SavedConnectionCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    connector_id: str = Field(default="", max_length=64, description="UI connector card id")
    connection: "DatabaseConnectionConfig"
    save_password: bool = Field(default=False, description="Store the secret encrypted at rest")
    user_id: str = Field(default="anonymous", max_length=128)


class SavedConnection(BaseModel):
    id: str
    user_id: str
    name: str
    connector_id: str = ""
    type: str
    host: str
    port: int
    database: str = ""
    username: str | None = None
    auth_type: str = "username_password"
    driver: str | None = None
    ssl_mode: str | None = None
    aws_region: str | None = None
    has_secret: bool = Field(default=False, description="Whether a password is stored for reuse")
    last_tested_at: str | None = None
    last_test_status: str | None = None
    created_at: str
    updated_at: str


class SavedConnectionUseRequest(BaseModel):
    password: str | None = Field(default=None, description="Supply when the secret was not stored")
    access_token: str | None = None


class TestColumnEligibility(BaseModel):
    """Which columns a statistical test may legally be run on."""

    role: str = Field(..., description="x_column, y_column, value_column, or group_column")
    label: str = ""
    requirement: str = ""
    columns: list[str] = Field(default_factory=list)


class TestEligibility(BaseModel):
    test_type: str
    title: str = ""
    runnable: bool = False
    reason: str = ""
    roles: list[TestColumnEligibility] = Field(default_factory=list)


class TestEligibilityResult(BaseModel):
    source_name: str = ""
    tests: list[TestEligibility] = Field(default_factory=list)


class TestEligibilityRequest(BaseModel):
    source_name: str = ""
    columns: list["ProfileSchemaColumn"] = Field(default_factory=list)
    distinct_counts: dict[str, int] = Field(default_factory=dict)


class ProfilingConfigRequest(BaseModel):
    """Ask the agent to write or edit a profiling configuration."""

    instruction: str = Field(default="", max_length=5000, description="What the analyst asked for")
    user_id: str = Field(default="anonymous", max_length=128)
    source_name: str = Field(default="", max_length=512)
    columns: list["ProfileSchemaColumn"] = Field(default_factory=list, description="Available columns")
    distinct_counts: dict[str, int] = Field(default_factory=dict, description="Cardinality per column")
    current_config: "ProfilingRunConfig | None" = Field(default=None, description="Config being edited")
    document_ids: list[str] = Field(default_factory=list, description="Requirement documents to read")
    pii_columns: list["PiiColumnAssessment"] = Field(
        default_factory=list,
        description="Detector output, so the agent can keep or change a classification",
    )


class ProfilingConfigDraft(BaseModel):
    """A configuration the analyst reviews before anything runs."""

    config: "ProfilingRunConfig"
    summary: str = Field(default="", description="What this configuration does, in one paragraph")
    changes: list[str] = Field(default_factory=list, description="What changed against the previous config")
    questions: list[str] = Field(default_factory=list, description="What the agent still needs to know")
    evidence: list[str] = Field(default_factory=list, description="Requirements or columns this was derived from")
    used_llm: bool = Field(default=False, description="False when the deterministic fallback produced it")


class ProfileResult(BaseModel):
    profile_metadata: ProfileMetadata = Field(..., description="How profiling metrics were computed")
    source: ProfileSource = Field(..., description="Profiled data source")
    dataset_summary: DatasetSummary = Field(..., description="Dataset-level counts")
    columns: list[ColumnProfile] = Field(default_factory=list, description="Column profiles")
    relationships: ProfileRelationships = Field(..., description="Cross-column relationships")
    findings: list[ProfileFinding] = Field(default_factory=list, description="Automatic findings")
    quality_summary: QualitySummary = Field(..., description="Finding counts by severity")
    agent_run: AgentRunSummary | None = Field(default=None, description="Agent observability run summary")
    agent_status: AgentWorkflowStatus | None = Field(default=None, description="Agent workflow status")
    governance: dict[str, object] = Field(default_factory=dict, description="PII, HITL, and trace governance summary")
    pii_summary: PiiSummary = Field(default_factory=PiiSummary, description="PII detection and masking status")
    validations: list[ValidationResult] = Field(default_factory=list, description="Data quality and validation rule results")
    validation_summary: ValidationSummary = Field(default_factory=ValidationSummary, description="Validation pass/fail counts")
    hypothesis_tests: list["StatisticalTestResult"] = Field(default_factory=list, description="Hypothesis tests run with this profile")
    cleaning_recommendations: list[CleaningRecommendation] = Field(default_factory=list, description="Suggested, never-applied data cleaning actions")
    agent_insights: list[AgentInsight] = Field(default_factory=list, description="Agent explanations of the findings")
    hitl_summary: dict[str, int] = Field(default_factory=dict, description="HITL review status counts")
    run_config: ProfilingRunConfig | None = Field(default=None, description="Configuration this run executed")


class ProfileReportSummary(BaseModel):
    run_id: str = Field(..., description="Profiling agent run identifier")
    user_id: str = Field(default="anonymous", description="Owner user id")
    workspace_id: str = Field(default="ws-unclassified", description="Owning workspace")
    folder_id: str | None = Field(default=None, description="Workspace folder")
    source_name: str = Field(..., description="File, table, sheet, or query name")
    source_type: str = Field(..., description="Profiled source type")
    row_count: int = Field(default=0, ge=0, description="Profiled row count")
    column_count: int = Field(default=0, ge=0, description="Profiled column count")
    warning_count: int = Field(default=0, ge=0, description="Warning finding count")
    critical_count: int = Field(default=0, ge=0, description="Critical finding count")
    created_at: str = Field(..., description="Report persistence timestamp")


class ProfileReportRecord(ProfileReportSummary):
    report: ProfileResult = Field(..., description="Persisted profile report payload")


class WorkspaceDetail(WorkspaceSummary):
    folders: list[WorkspaceFolder] = Field(default_factory=list)
    reports: list[ProfileReportSummary] = Field(default_factory=list)
    artifacts: list[WorkspaceArtifact] = Field(default_factory=list)


class ProfileCollectionSummary(BaseModel):
    source_count: int = Field(..., ge=0, description="Number of profiled files or sheets")
    total_row_count: int = Field(..., ge=0, description="Total rows across sources")
    total_column_count: int = Field(..., ge=0, description="Total columns across sources")


class ProfileCollectionResult(BaseModel):
    profile_metadata: ProfileMetadata = Field(..., description="How collection profiling was computed")
    collection_type: str = Field(..., description="multi_csv or excel_workbook")
    collection_name: str = Field(..., description="Collection name")
    collection_summary: ProfileCollectionSummary = Field(..., description="Collection-level counts")
    sources: list[ProfileResult] = Field(default_factory=list, description="Per-source profile results")
    relationships: ProfileRelationships = Field(..., description="Cross-source relationships")


class ProfileSectionsResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name, sheet name, or table name")
    source_type: str = Field(..., description="Source type")
    requested_sections: list[str] = Field(default_factory=list, description="Requested sections")
    sections: dict[str, object] = Field(default_factory=dict, description="Selected profiling outputs")
    errors: list[dict[str, str]] = Field(default_factory=list, description="Invalid section messages")


class StatisticalTestResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name or source name")
    test_type: str = Field(..., description="Statistical test type")
    columns: list[str] = Field(default_factory=list, description="Columns used by the test")
    statistic: float | None = Field(default=None, description="Test statistic")
    p_value: float | None = Field(default=None, description="P-value")
    alpha: float = Field(default=0.05, description="Significance threshold")
    significant: bool | None = Field(default=None, description="Whether p_value < alpha")
    sample_size: int = Field(default=0, ge=0, description="Rows used after dropping nulls")
    groups: dict[str, int] = Field(default_factory=dict, description="Group sizes when applicable")
    effect_size: float | None = Field(default=None, description="Optional effect size")
    interpretation: str = Field(..., description="Analyst-friendly interpretation")


class StatisticalTestSpec(BaseModel):
    test_type: str = Field(..., description="Statistical test type")
    x_column: str | None = Field(default=None, description="X column for pairwise tests")
    y_column: str | None = Field(default=None, description="Y column for pairwise tests")
    value_column: str | None = Field(default=None, description="Numeric value column for grouped tests")
    group_column: str | None = Field(default=None, description="Group column for grouped tests")
    alpha: float = Field(default=0.05, description="Significance threshold")


class StatisticalTestBatchResult(BaseModel):
    source_name: str = Field(..., description="Uploaded file name or source name")
    results: list[StatisticalTestResult] = Field(default_factory=list, description="Successful tests")
    errors: list[dict[str, str]] = Field(default_factory=list, description="Failed test messages")


# Forward references above point at StatisticalTestSpec / StatisticalTestResult, which are
# declared at the bottom of this module. Rebuild them once the names exist.
ProfilingRunConfig.model_rebuild()
ProfilingConfigRequest.model_rebuild()
ProfilingConfigDraft.model_rebuild()
ProfileResult.model_rebuild()
ProfileReportRecord.model_rebuild()
DatabaseRunRequest.model_rebuild()
SavedConnectionCreateRequest.model_rebuild()
TestEligibilityRequest.model_rebuild()
StatisticalTestSaveRequest.model_rebuild()
