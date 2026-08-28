"""Rule-based profiling planner.

The planner decides which metrics are useful for each column from its data type,
then narrows that by whatever the analyst configured: a column subset, a metric
group subset, and the advanced options. Both the upload and the database path
build their plan here, so the two flows compute the same thing.
"""

from __future__ import annotations

from dataclasses import dataclass

from src.models.schemas import ProfilingRunConfig
from src.profiling.metrics import MetricName, is_complex_type, is_numeric_type, is_temporal_type

# Metric groups are what the UI offers; each maps to the metrics an executor runs.
METRIC_GROUPS: dict[str, tuple[MetricName, ...]] = {
    "null_analysis": (MetricName.NULL_COUNT,),
    "distinct_analysis": (MetricName.DISTINCT_COUNT,),
    "basic_statistics": (
        MetricName.MIN,
        MetricName.MAX,
        MetricName.AVG,
        MetricName.STDDEV,
        MetricName.MEDIAN,
        MetricName.P25,
        MetricName.P75,
    ),
    "outlier_detection": (MetricName.OUTLIER_COUNT,),
    "pattern_detection": (MetricName.REGEX_PATTERNS,),
    "pii_detection": (MetricName.PII_DETECTION,),
    "top_values": (MetricName.TOP_VALUES,),
    "sample_values": (MetricName.SAMPLE_VALUES,),
}

METRIC_GROUP_LABELS: dict[str, str] = {
    "null_analysis": "Null analysis",
    "distinct_analysis": "Distinct analysis",
    "basic_statistics": "Basic statistics",
    "outlier_detection": "Outlier detection",
    "pattern_detection": "Pattern detection",
    "pii_detection": "PII detection",
    "top_values": "Top values",
    "sample_values": "Sample values",
}

DEFAULT_METRIC_GROUPS = tuple(METRIC_GROUPS)

# Null and distinct counts back the completeness and uniqueness numbers every
# report section reads, so they are computed even when a group is switched off.
ALWAYS_ON = (MetricName.NULL_COUNT, MetricName.DISTINCT_COUNT)


@dataclass(frozen=True)
class ColumnPlan:
    name: str
    data_type: str
    metrics: tuple[MetricName, ...]


@dataclass(frozen=True)
class ProfilePlan:
    table_metrics: tuple[MetricName, ...]
    columns: tuple[ColumnPlan, ...]
    top_values_limit: int = 5
    sample_size: int | None = None
    correlation_enabled: bool = True


class ProfilingPlanner:
    def build_plan(
        self,
        schema: list[dict[str, str]],
        config: ProfilingRunConfig | None = None,
    ) -> ProfilePlan:
        config = config or ProfilingRunConfig()
        options = config.options
        allowed_metrics = _allowed_metrics(config.metrics, options)
        selected_columns = {name for name in config.columns if name}

        columns = []
        for column in schema:
            column_name = column["name"]
            if selected_columns and column_name not in selected_columns:
                continue
            data_type = column["data_type"]

            if is_complex_type(data_type):
                columns.append(
                    ColumnPlan(
                        name=column_name,
                        data_type=data_type,
                        metrics=(MetricName.NULL_COUNT,),
                    )
                )
                continue

            metrics = [
                MetricName.NULL_COUNT,
                MetricName.DISTINCT_COUNT,
                MetricName.SAMPLE_VALUES,
            ]
            if is_numeric_type(data_type) or is_temporal_type(data_type):
                metrics.extend([MetricName.MIN, MetricName.MAX])
            if is_numeric_type(data_type):
                metrics.extend(
                    [
                        MetricName.AVG,
                        MetricName.STDDEV,
                        MetricName.MEDIAN,
                        MetricName.P25,
                        MetricName.P75,
                    ]
                )
                if not is_identifier_column(column_name):
                    metrics.append(MetricName.OUTLIER_COUNT)
            if not is_numeric_type(data_type):
                metrics.append(MetricName.REGEX_PATTERNS)
            metrics.append(MetricName.PII_DETECTION)
            metrics.append(MetricName.TOP_VALUES)

            kept = tuple(metric for metric in metrics if metric in allowed_metrics)
            columns.append(ColumnPlan(name=column_name, data_type=data_type, metrics=kept))

        return ProfilePlan(
            table_metrics=(MetricName.ROW_COUNT,),
            columns=tuple(columns),
            top_values_limit=options.top_values_limit,
            sample_size=options.sample_size if options.sampling_enabled else None,
            correlation_enabled=options.correlation_enabled,
        )


def _allowed_metrics(metric_groups: list[str], options) -> set[MetricName]:
    groups = [group for group in metric_groups if group in METRIC_GROUPS] or list(DEFAULT_METRIC_GROUPS)
    if not options.pattern_detection:
        groups = [group for group in groups if group != "pattern_detection"]
    if options.outlier_method == "none":
        groups = [group for group in groups if group != "outlier_detection"]

    allowed: set[MetricName] = set(ALWAYS_ON)
    for group in groups:
        allowed.update(METRIC_GROUPS[group])
    return allowed


def is_identifier_column(column_name: str) -> bool:
    normalized = column_name.lower().strip()
    compact = normalized.replace("_", "")
    identifier_names = {
        "id",
        "student_id",
        "customer_id",
        "order_id",
        "user_id",
        "transaction_id",
        "product_id",
    }
    return normalized in identifier_names or normalized.endswith("_id") or compact.endswith("id")
