"""Agent workflow orchestration around deterministic profiling results.

The workflow takes a raw profile and turns it into the artefact the product
promises: validated, masked, explained, and queued for human review. Every step
here is deterministic — the LLM explains results later, in chat, and never
invents one.

Order matters in one place: masking runs before the cleaning advisor, so no
recommendation can quote a raw sensitive value back to the reader.
"""

from __future__ import annotations

from time import perf_counter

from src.agents.db.rows import DEFAULT_WORKSPACE_ID
from src.agents.hitl import hitl_store
from src.agents.persistence import agent_repository
from src.agents.tracing import trace_store
from src.models.schemas import (
    AgentInsight,
    AgentRun,
    AgentRunSummary,
    AgentWorkflowStatus,
    ProfileResult,
    ProfilingRunConfig,
    QualitySummary,
    StatisticalTestResult,
)
from src.profiling import pii_policy
from src.profiling.cleaning import build_recommendations
from src.profiling.quality_rules import (
    RuleContext,
    rule_engine,
    summarize,
    validation_findings,
)


class ProfilingAgentWorkflow:
    def __init__(self, trace_service=None, hitl_service=None, repository=None) -> None:
        self.trace_store = trace_service or trace_store
        self.hitl_store = hitl_service or hitl_store
        self.repository = repository or agent_repository

    def complete_profile(
        self,
        profile: ProfileResult,
        user_id: str = "anonymous",
        workspace_id: str = DEFAULT_WORKSPACE_ID,
        config: ProfilingRunConfig | None = None,
        rule_violations: dict[str, int] | None = None,
        hypothesis_tests: list[StatisticalTestResult] | None = None,
    ) -> ProfileResult:
        started = perf_counter()
        config = config or ProfilingRunConfig()
        run = self.trace_store.start_run(profile.source.name, profile.source.type)
        run.metrics = {"user_id": user_id, "workspace_id": workspace_id}
        self.repository.save_run(run)

        self.trace_store.add_event(
            run.run_id,
            event_type="workflow_step",
            component="agent_workflow",
            tool_name="ingest_source",
            input_summary=f"{profile.source.type}:{profile.source.name}",
            output_summary="Source accepted for governance workflow.",
        )
        self.trace_store.add_event(
            run.run_id,
            event_type="workflow_step",
            component="agent_workflow",
            tool_name="schema_inspection",
            input_summary="Profile schema summary only.",
            output_summary=f"{profile.dataset_summary.column_count} columns, {profile.dataset_summary.row_count} rows.",
        )

        with self.trace_store.span(run.run_id, "agent_tool", "validate_rules", "Configured quality rules"):
            validations = self._run_validations(profile, config, rule_violations)
            profile.validations = validations
            profile.validation_summary = summarize(validations)
            profile.findings.extend(validation_findings(validations))

        profile.hypothesis_tests = hypothesis_tests or []

        with self.trace_store.span(run.run_id, "agent_tool", "pii_detection", "Column samples and top values"):
            pii_summary = pii_policy.apply_to_profile(
                profile,
                config.pii_policies,
                masking_enabled=config.pii_masking_enabled,
                detection_enabled=config.pii_detection_enabled,
            )
            profile.pii_summary = pii_summary

        # Runs on the masked profile so no recommendation can echo a raw value.
        with self.trace_store.span(run.run_id, "agent_tool", "cleaning_advisor", "Masked metrics and validations"):
            profile.cleaning_recommendations = build_recommendations(
                profile.columns,
                profile.dataset_summary.row_count,
                validations,
                pii_summary,
                profile.source.name,
            )

        profile.quality_summary = _summarize_findings(profile)

        with self.trace_store.span(run.run_id, "agent_tool", "hitl_proposal", "Governance-sensitive findings"):
            hitl_records = self.hitl_store.create_from_profile(run.run_id, profile, user_id=user_id)

        profile.hitl_summary = {
            "pending": sum(record.status == "pending" for record in hitl_records),
            "approved": 0,
            "rejected": 0,
            "total": len(hitl_records),
        }
        profile.agent_insights = _build_insights(profile)
        profile.run_config = config

        pii_findings = sum(len(column.pii_detection) for column in profile.columns)
        metrics = {
            "user_id": user_id,
            "workspace_id": workspace_id,
            "profiling_runtime_ms": int((perf_counter() - started) * 1000),
            "rows_profiled": profile.dataset_summary.row_count,
            "columns_profiled": profile.dataset_summary.column_count,
            "null_findings_count": sum(
                1
                for finding in profile.findings
                if "missing" in finding.message.lower() or "null" in finding.message.lower()
            ),
            "pii_findings_count": pii_findings,
            "pii_columns_masked": len(pii_summary.masked_columns),
            "validations_total": profile.validation_summary.total,
            "validations_failed": profile.validation_summary.failed,
            "hypothesis_tests_run": len(profile.hypothesis_tests),
            "cleaning_recommendations": len(profile.cleaning_recommendations),
            "warnings_count": profile.quality_summary.warning_count,
            "critical_count": profile.quality_summary.critical_count,
            "hitl_pending_count": len(hitl_records),
            "hitl_approved_count": 0,
            "hitl_rejected_count": 0,
            "masked_values_count": pii_summary.masked_value_count,
            "tool_success_rate": 1.0,
            "tool_error_rate": 0.0,
            "token_usage_prompt": None,
            "token_usage_completion": None,
        }
        finished_run = self.trace_store.finish_run(run.run_id, "completed", metrics)

        profile.agent_run = _build_run_summary(finished_run)
        profile.agent_status = AgentWorkflowStatus(
            run_id=run.run_id,
            status="completed",
            current_step="report_generation",
            steps=[
                "ingest_source",
                "inspect_schema",
                "select_profiling_plan",
                "run_profiling_tools",
                "run_validation_rules",
                "detect_findings",
                "detect_pii",
                "apply_masking_policy",
                "recommend_cleaning",
                "create_hitl_items",
                "generate_report",
            ],
            safe_summary=(
                f"Profiled {profile.dataset_summary.row_count} rows and "
                f"{profile.dataset_summary.column_count} columns. "
                f"{profile.validation_summary.failed} of {profile.validation_summary.total} "
                "validation rule(s) failed. "
                f"{pii_findings} PII signal(s) detected across "
                f"{len(pii_summary.masked_columns)} masked column(s). "
                f"{len(hitl_records)} HITL decision(s) are pending."
            ),
        )
        profile.governance = {
            "pii_columns": pii_summary.detected_columns,
            "masked_columns": pii_summary.masked_columns,
            "unmasked_pii_columns": pii_summary.unmasked_pii_columns,
            "masked_values_count": pii_summary.masked_value_count,
            "masking_enabled": pii_summary.masking_enabled,
            "hitl_pending_count": len(hitl_records),
            "validations_failed": profile.validation_summary.failed,
            "trace_url": f"/monitoring/runs/{run.run_id}",
        }

        self.trace_store.add_event(
            run.run_id,
            event_type="workflow_step",
            component="agent_workflow",
            tool_name="report_generation",
            input_summary="Safe profile summary.",
            output_summary=profile.agent_status.safe_summary,
        )
        self.repository.save_profile_report(profile, user_id=user_id, workspace_id=workspace_id)
        return profile

    def _run_validations(
        self,
        profile: ProfileResult,
        config: ProfilingRunConfig,
        rule_violations: dict[str, int] | None,
    ):
        if not config.rules:
            return []
        counts = rule_violations or {}
        context = RuleContext(
            row_count=profile.dataset_summary.row_count,
            columns={column.name: column for column in profile.columns},
            dialect=_dialect_for(profile.source.type),
            all_column_names=[column.name for column in profile.columns],
        )
        return rule_engine.evaluate(config.rules, context, lambda sql: counts.get(sql))


def _dialect_for(source_type: str) -> str:
    """A file is profiled by DuckDB; a database target keeps its own dialect."""
    return source_type if source_type in {"postgresql", "sql_server"} else "duckdb"


def _summarize_findings(profile: ProfileResult) -> QualitySummary:
    return QualitySummary(
        critical_count=sum(1 for finding in profile.findings if finding.severity == "critical"),
        warning_count=sum(1 for finding in profile.findings if finding.severity == "warning"),
        info_count=sum(1 for finding in profile.findings if finding.severity == "info"),
    )


def _build_insights(profile: ProfileResult) -> list[AgentInsight]:
    """Plain-language reading of the numbers, kept deterministic and PII-safe."""
    insights: list[AgentInsight] = []
    row_count = profile.dataset_summary.row_count

    incomplete = [column for column in profile.columns if column.null_ratio > 0]
    if incomplete:
        worst = max(incomplete, key=lambda column: column.null_ratio)
        insights.append(
            AgentInsight(
                title="Completeness",
                detail=(
                    f"{len(incomplete)} of {len(profile.columns)} columns have missing values. "
                    f"'{worst.name}' is the least complete at {worst.null_ratio:.1%}."
                ),
                category="quality",
                columns=[column.name for column in incomplete[:8]],
            )
        )
    else:
        insights.append(
            AgentInsight(
                title="Completeness",
                detail="Every profiled column is fully populated.",
                category="quality",
            )
        )

    keys = [
        column.name
        for column in profile.columns
        if row_count > 1 and column.distinct_count == row_count - column.null_count
    ]
    if keys:
        insights.append(
            AgentInsight(
                title="Key candidates",
                detail=(
                    f"{', '.join(keys[:5])} hold a distinct value on every row. "
                    "They need human confirmation before being treated as keys."
                ),
                category="structure",
                columns=keys[:8],
            )
        )

    outliers = [
        column for column in profile.columns
        if column.outlier and column.outlier.outlier_ratio >= 0.05
    ]
    if outliers:
        insights.append(
            AgentInsight(
                title="Distribution",
                detail=(
                    f"{len(outliers)} numeric column(s) carry more than 5% IQR outliers, "
                    "so means and standard deviations will read high."
                ),
                category="distribution",
                columns=[column.name for column in outliers[:8]],
            )
        )

    strong = [
        correlation for correlation in profile.relationships.correlations
        if correlation.strength == "strong"
    ]
    if strong:
        pairs = ", ".join(
            f"{item.left_column}~{item.right_column} ({item.coefficient:.2f})" for item in strong[:4]
        )
        insights.append(
            AgentInsight(
                title="Relationships",
                detail=f"Strongly correlated numeric pairs: {pairs}.",
                category="relationships",
            )
        )

    if profile.pii_summary.detected_columns:
        insights.append(
            AgentInsight(
                title="Sensitive data",
                detail=(
                    f"{len(profile.pii_summary.detected_columns)} column(s) look sensitive; "
                    f"{len(profile.pii_summary.masked_columns)} are masked in this report"
                    + (
                        f". {len(profile.pii_summary.unmasked_pii_columns)} remain unmasked and need review."
                        if profile.pii_summary.unmasked_pii_columns
                        else "."
                    )
                ),
                category="privacy",
                columns=profile.pii_summary.detected_columns[:8],
            )
        )

    if profile.validation_summary.total:
        insights.append(
            AgentInsight(
                title="Validation",
                detail=(
                    f"{profile.validation_summary.passed} passed, "
                    f"{profile.validation_summary.failed} failed, "
                    f"{profile.validation_summary.skipped} skipped out of "
                    f"{profile.validation_summary.total} configured rule(s)."
                ),
                category="validation",
            )
        )

    significant = [test for test in profile.hypothesis_tests if test.significant]
    if profile.hypothesis_tests:
        insights.append(
            AgentInsight(
                title="Hypothesis tests",
                detail=(
                    f"{len(significant)} of {len(profile.hypothesis_tests)} test(s) reached "
                    "significance at the configured alpha."
                ),
                category="statistics",
            )
        )

    return insights


def _build_run_summary(run: AgentRun) -> AgentRunSummary:
    return AgentRunSummary(
        run_id=run.run_id,
        trace_id=run.run_id,
        status=run.status,
        metrics=run.metrics,
    )
