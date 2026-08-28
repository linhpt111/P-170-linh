"""Data cleaning suggestions derived from a completed profile.

Everything here is a *recommendation*. The platform never rewrites a source: the
analyst reads the suggested action, and applies it in their own pipeline if they
agree. `CleaningRecommendation.applied` is therefore always false.
"""

from __future__ import annotations

from src.models.schemas import (
    CleaningRecommendation,
    ColumnProfile,
    PiiSummary,
    ValidationResult,
)
from src.profiling.metrics import is_numeric_type, is_temporal_type


def build_recommendations(
    columns: list[ColumnProfile],
    row_count: int,
    validations: list[ValidationResult] | None = None,
    pii_summary: PiiSummary | None = None,
    source_name: str = "source",
) -> list[CleaningRecommendation]:
    recommendations: list[CleaningRecommendation] = []
    quoted_source = _quote(source_name)

    for column in columns:
        name = column.name
        quoted = _quote(name)

        if row_count and column.null_count == row_count:
            recommendations.append(
                CleaningRecommendation(
                    id=f"drop_empty_{name}",
                    column=name,
                    issue="Column is entirely null.",
                    action=f"Drop '{name}' from the model, or backfill it at the source.",
                    rationale="A fully null column carries no information and skews completeness metrics.",
                    severity="critical",
                    sql_hint=f"ALTER TABLE {quoted_source} DROP COLUMN {quoted};",
                )
            )
        elif column.null_ratio >= 0.2:
            recommendations.append(
                CleaningRecommendation(
                    id=f"impute_{name}",
                    column=name,
                    issue=f"{column.null_ratio:.1%} of values are missing.",
                    action=(
                        f"Decide a missing-value policy for '{name}': impute with the median, "
                        "carry forward, or mark the row incomplete."
                        if is_numeric_type(column.data_type)
                        else f"Decide a missing-value policy for '{name}': default category or reject the row."
                    ),
                    rationale="High missingness makes aggregates unreliable and hides upstream capture gaps.",
                    severity="warning",
                    sql_hint=(
                        f"SELECT COUNT(*) FROM {quoted_source} WHERE {quoted} IS NULL;"
                    ),
                )
            )

        if column.outlier and column.outlier.outlier_ratio >= 0.05:
            bounds = f"{column.outlier.lower_bound} .. {column.outlier.upper_bound}"
            recommendations.append(
                CleaningRecommendation(
                    id=f"outliers_{name}",
                    column=name,
                    issue=f"{column.outlier.outlier_ratio:.1%} of values sit outside the IQR fence.",
                    action=(
                        f"Review '{name}' values outside {bounds}. Cap, winsorise, or confirm "
                        "they are genuine extremes before aggregating."
                    ),
                    rationale="IQR outliers move means and standard deviations far more than medians.",
                    severity="warning",
                    sql_hint=(
                        f"SELECT * FROM {quoted_source} WHERE {quoted} < {column.outlier.lower_bound} "
                        f"OR {quoted} > {column.outlier.upper_bound};"
                    ),
                )
            )

        if (
            not is_numeric_type(column.data_type)
            and not is_temporal_type(column.data_type)
            and _looks_like_inconsistent_casing(column)
        ):
            recommendations.append(
                CleaningRecommendation(
                    id=f"normalize_case_{name}",
                    column=name,
                    issue=f"'{name}' has values that differ only by case or padding.",
                    action=f"Normalise '{name}' with TRIM and a consistent case before grouping.",
                    rationale="Case and whitespace variants split what should be one category.",
                    severity="warning",
                    sql_hint=f"SELECT DISTINCT LOWER(TRIM({quoted})) FROM {quoted_source};",
                )
            )

        if name.lower().endswith("_id") and row_count > 1 and column.distinct_count < row_count - column.null_count:
            duplicates = row_count - column.null_count - column.distinct_count
            recommendations.append(
                CleaningRecommendation(
                    id=f"dedupe_{name}",
                    column=name,
                    issue=f"Identifier-like column repeats {duplicates} value(s).",
                    action=f"Deduplicate on '{name}' or confirm the grain is not one row per {name}.",
                    rationale="A repeated identifier breaks joins and double counts downstream metrics.",
                    severity="warning",
                    sql_hint=(
                        f"SELECT {quoted}, COUNT(*) FROM {quoted_source} "
                        f"GROUP BY {quoted} HAVING COUNT(*) > 1;"
                    ),
                )
            )

    for validation in validations or []:
        if validation.status != "failed":
            continue
        recommendations.append(
            CleaningRecommendation(
                id=f"fix_{validation.rule_id or validation.rule_type}",
                column=validation.column,
                issue=validation.message,
                action=_action_for_rule(validation),
                rationale=f"Expected {validation.expected}; observed {validation.observed}.",
                severity=validation.severity,
            )
        )

    if pii_summary and pii_summary.unmasked_pii_columns:
        recommendations.append(
            CleaningRecommendation(
                id="pii_unmasked",
                column=None,
                issue=(
                    "Sensitive columns are exposed without masking: "
                    f"{', '.join(pii_summary.unmasked_pii_columns[:8])}."
                ),
                action="Apply a masking policy to these columns, or record the approval that allows raw access.",
                rationale="Unmasked PII in a shared report widens the audience for sensitive data.",
                severity="critical",
            )
        )

    return recommendations


def _action_for_rule(validation: ValidationResult) -> str:
    column = validation.column or "the source"
    actions = {
        "not_null": f"Backfill or reject rows where {column} is null.",
        "max_null_ratio": f"Investigate why {column} exceeds the allowed missing-value share.",
        "unique": f"Deduplicate {column} before using it as a key.",
        "accepted_values": f"Map unexpected {column} values onto the allowed set, or extend the set.",
        "range": f"Clamp or quarantine {column} values outside the accepted range.",
        "regex": f"Standardise the format of {column} to match the expected pattern.",
        "max_length": f"Truncate or reject over-long {column} values at ingestion.",
        "type_consistency": f"Cast {column} at ingestion and route uncastable rows to a quarantine table.",
        "freshness": "Check the loading job; the newest record is older than the freshness window.",
        "min_row_count": "Verify the extract completed; the source returned fewer rows than expected.",
        "no_duplicate_rows": "Add a distinct step or a natural key to remove fully duplicated rows.",
    }
    return actions.get(validation.rule_type, f"Review {column} against the {validation.rule_type} rule.")


def _looks_like_inconsistent_casing(column: ColumnProfile) -> bool:
    values = [str(item.value) for item in column.top_values if item.value is not None]
    values += [str(value) for value in column.sample_values if value is not None]
    if len(values) < 2:
        return False
    normalized = {value.strip().lower() for value in values}
    return len(normalized) < len({value for value in values})


def _quote(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'
