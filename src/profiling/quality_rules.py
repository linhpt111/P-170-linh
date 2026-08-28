"""Declarative data quality and validation rules.

Rules are data, not code, so a new check never means editing an executor. Each
rule is evaluated one of two ways:

* from the profile that was already computed (nulls, distincts, row counts), or
* by counting violations in the source itself, which for a database means one
  pushdown query rather than pulling the table across the wire.

Both paths produce the same `ValidationResult`, so the report does not care
where a source lives.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from src.models.schemas import (
    ColumnProfile,
    DataQualityRule,
    ProfileFinding,
    ValidationResult,
    ValidationSummary,
)
from src.profiling.metrics import is_numeric_type, is_temporal_type

# Looks up a precomputed violation count by rule key. Returns None when the executor
# could not evaluate that rule against the source.
ViolationCounter = Callable[[str], Any]

RULE_CATALOG: list[dict[str, Any]] = [
    {
        "rule_type": "not_null",
        "label": "Not null",
        "scope": "column",
        "description": "Every row must have a value in this column.",
        "params": [],
        "applies_to": "any",
    },
    {
        "rule_type": "max_null_ratio",
        "label": "Max null ratio",
        "scope": "column",
        "description": "The share of missing values must stay under a threshold.",
        "params": [{"name": "threshold", "type": "number", "default": 0.05, "label": "Max ratio (0-1)"}],
        "applies_to": "any",
    },
    {
        "rule_type": "unique",
        "label": "Unique",
        "scope": "column",
        "description": "Non-null values in this column must not repeat.",
        "params": [],
        "applies_to": "any",
    },
    {
        "rule_type": "accepted_values",
        "label": "Accepted values",
        "scope": "column",
        "description": "Values must come from an allowed list.",
        "params": [{"name": "values", "type": "list", "default": [], "label": "Allowed values"}],
        "applies_to": "categorical",
    },
    {
        "rule_type": "range",
        "label": "Value range",
        "scope": "column",
        "description": "Numeric values must fall inside a business range.",
        "params": [
            {"name": "min", "type": "number", "default": None, "label": "Minimum"},
            {"name": "max", "type": "number", "default": None, "label": "Maximum"},
        ],
        "applies_to": "numeric",
    },
    {
        "rule_type": "regex",
        "label": "Pattern match",
        "scope": "column",
        "description": "Text values must match a regular expression.",
        "params": [{"name": "pattern", "type": "text", "default": "", "label": "Regex"}],
        "applies_to": "text",
    },
    {
        "rule_type": "max_length",
        "label": "Max length",
        "scope": "column",
        "description": "Text values must not exceed a length.",
        "params": [{"name": "max", "type": "number", "default": 255, "label": "Max characters"}],
        "applies_to": "text",
    },
    {
        "rule_type": "type_consistency",
        "label": "Type consistency",
        "scope": "column",
        "description": "Every value must be castable to the expected type.",
        "params": [
            {
                "name": "target_type",
                "type": "choice",
                "default": "numeric",
                "choices": ["numeric", "integer", "date", "boolean"],
                "label": "Expected type",
            }
        ],
        "applies_to": "any",
    },
    {
        "rule_type": "freshness",
        "label": "Freshness",
        "scope": "column",
        "description": "The newest timestamp must be recent enough.",
        "params": [{"name": "max_age_days", "type": "number", "default": 30, "label": "Max age (days)"}],
        "applies_to": "temporal",
    },
    {
        "rule_type": "min_row_count",
        "label": "Minimum row count",
        "scope": "table",
        "description": "The source must contain at least this many rows.",
        "params": [{"name": "min", "type": "number", "default": 1, "label": "Minimum rows"}],
        "applies_to": "table",
    },
    {
        "rule_type": "no_duplicate_rows",
        "label": "No duplicate rows",
        "scope": "table",
        "description": "The source must not contain fully duplicated rows.",
        "params": [],
        "applies_to": "table",
    },
]

_PROFILE_ONLY_RULES = {"not_null", "max_null_ratio", "unique", "min_row_count"}


@dataclass
class RuleContext:
    """Everything a rule needs that does not require touching the source again."""

    row_count: int
    columns: dict[str, ColumnProfile] = field(default_factory=dict)
    table_reference: str = ""
    dialect: str = "duckdb"
    all_column_names: list[str] = field(default_factory=list)


class RuleEngine:
    """Evaluates a rule set and reports each outcome individually."""

    def evaluate(
        self,
        rules: list[DataQualityRule],
        context: RuleContext,
        count_violations: ViolationCounter | None = None,
    ) -> list[ValidationResult]:
        results: list[ValidationResult] = []
        for index, rule in enumerate(rules):
            if not rule.enabled:
                continue
            rule_id = rule.id or f"rule_{index + 1}"
            try:
                results.append(self._evaluate_one(rule, rule_id, context, count_violations))
            except Exception as error:  # one bad rule must not lose the other results
                results.append(
                    ValidationResult(
                        rule_id=rule_id,
                        rule_type=rule.rule_type,
                        column=rule.column,
                        status="error",
                        severity=rule.severity,
                        message=f"Rule could not be evaluated: {error}",
                    )
                )
        return results

    def _evaluate_one(
        self,
        rule: DataQualityRule,
        rule_id: str,
        context: RuleContext,
        count_violations: ViolationCounter | None,
    ) -> ValidationResult:
        if rule.rule_type in _PROFILE_ONLY_RULES:
            return self._evaluate_from_profile(rule, rule_id, context)

        if rule.column and rule.column not in context.columns and rule.column not in context.all_column_names:
            return _skipped(rule, rule_id, f"Column '{rule.column}' is not in the profiled scope.")

        if build_violation_query(rule, context) is None:
            return _skipped(rule, rule_id, f"The {context.dialect} dialect cannot evaluate this rule.")
        if count_violations is None:
            return _skipped(rule, rule_id, "No source connection was available to evaluate this rule.")

        violations = count_violations(rule_key(rule))
        if violations is None:
            return _skipped(rule, rule_id, "The source did not return a result for this rule.")
        violations = int(violations)
        return _result(
            rule,
            rule_id,
            passed=violations == 0,
            expected=_expected_text(rule),
            observed=f"{violations} violating row(s)",
            message=_message(rule, violations, context.row_count),
        )

    def _evaluate_from_profile(
        self,
        rule: DataQualityRule,
        rule_id: str,
        context: RuleContext,
    ) -> ValidationResult:
        if rule.rule_type == "min_row_count":
            minimum = int(rule.params.get("min", 1) or 1)
            return _result(
                rule,
                rule_id,
                passed=context.row_count >= minimum,
                expected=f"at least {minimum} row(s)",
                observed=f"{context.row_count} row(s)",
                message=(
                    f"Source has {context.row_count} rows; the rule requires at least {minimum}."
                ),
            )

        column = context.columns.get(rule.column or "")
        if column is None:
            return _skipped(rule, rule_id, f"Column '{rule.column}' was not profiled.")

        if rule.rule_type == "not_null":
            return _result(
                rule,
                rule_id,
                passed=column.null_count == 0,
                expected="0 null value(s)",
                observed=f"{column.null_count} null value(s)",
                message=(
                    f"Column '{column.name}' is complete."
                    if column.null_count == 0
                    else f"Column '{column.name}' has {column.null_count} null value(s)."
                ),
            )

        if rule.rule_type == "max_null_ratio":
            threshold = float(rule.params.get("threshold", 0.05) or 0)
            return _result(
                rule,
                rule_id,
                passed=column.null_ratio <= threshold,
                expected=f"null ratio <= {threshold:.0%}",
                observed=f"{column.null_ratio:.1%}",
                message=(
                    f"Column '{column.name}' misses {column.null_ratio:.1%} of values "
                    f"against a {threshold:.0%} threshold."
                ),
            )

        non_null = max(context.row_count - column.null_count, 0)
        duplicates = max(non_null - column.distinct_count, 0)
        return _result(
            rule,
            rule_id,
            passed=duplicates == 0,
            expected="all non-null values distinct",
            observed=f"{duplicates} duplicate value(s)",
            message=(
                f"Column '{column.name}' is unique."
                if duplicates == 0
                else f"Column '{column.name}' repeats {duplicates} value(s)."
            ),
        )


def rule_key(rule: DataQualityRule) -> str:
    """Stable identity for a rule, so an executor and the engine agree on one result.

    Keyed on identity rather than generated SQL: the executor knows the real
    dialect and table reference, the engine does not.
    """
    return rule.id or f"{rule.rule_type}:{rule.column or '*'}"


def build_violation_query(rule: DataQualityRule, context: RuleContext) -> str | None:
    """SQL counting rows that break the rule, or None when the dialect cannot express it."""
    table = context.table_reference
    dialect = context.dialect
    column = _quote_identifier(rule.column or "", dialect)

    if rule.rule_type == "accepted_values":
        values = rule.params.get("values") or []
        if not values:
            return None
        allowed = ", ".join(_quote_literal(str(value)) for value in values)
        cast = _cast_text(column, dialect)
        return (
            f"SELECT COUNT(*) FROM {table} "
            f"WHERE {column} IS NOT NULL AND {cast} NOT IN ({allowed})"
        )

    if rule.rule_type == "range":
        minimum = rule.params.get("min")
        maximum = rule.params.get("max")
        conditions = []
        if minimum is not None:
            conditions.append(f"{column} < {float(minimum)}")
        if maximum is not None:
            conditions.append(f"{column} > {float(maximum)}")
        if not conditions:
            return None
        return (
            f"SELECT COUNT(*) FROM {table} "
            f"WHERE {column} IS NOT NULL AND ({' OR '.join(conditions)})"
        )

    if rule.rule_type == "regex":
        pattern = str(rule.params.get("pattern") or "")
        if not pattern:
            return None
        predicate = _regex_predicate(column, pattern, dialect)
        if predicate is None:
            return None
        return f"SELECT COUNT(*) FROM {table} WHERE {column} IS NOT NULL AND NOT ({predicate})"

    if rule.rule_type == "max_length":
        maximum = int(rule.params.get("max", 255) or 255)
        length = _length_expression(column, dialect)
        return f"SELECT COUNT(*) FROM {table} WHERE {column} IS NOT NULL AND {length} > {maximum}"

    if rule.rule_type == "type_consistency":
        target = str(rule.params.get("target_type") or "numeric")
        predicate = _castable_predicate(column, target, dialect)
        if predicate is None:
            return None
        return f"SELECT COUNT(*) FROM {table} WHERE {column} IS NOT NULL AND NOT ({predicate})"

    if rule.rule_type == "freshness":
        max_age_days = int(rule.params.get("max_age_days", 30) or 30)
        cutoff = (datetime.now(UTC) - timedelta(days=max_age_days)).strftime("%Y-%m-%d %H:%M:%S")
        # One violating row means "the newest value is older than the cutoff".
        return (
            f"SELECT CASE WHEN MAX({column}) IS NULL "
            f"OR MAX({column}) < {_timestamp_literal(cutoff, dialect)} THEN 1 ELSE 0 END "
            f"FROM {table}"
        )

    if rule.rule_type == "no_duplicate_rows":
        columns = context.all_column_names or list(context.columns)
        if not columns:
            return None
        grouped = ", ".join(_quote_identifier(name, dialect) for name in columns)
        return (
            f"SELECT COALESCE(SUM(duplicate_rows), 0) FROM ("
            f"SELECT COUNT(*) - 1 AS duplicate_rows FROM {table} "
            f"GROUP BY {grouped} HAVING COUNT(*) > 1) AS duplicate_groups"
        )

    return None


def summarize(results: list[ValidationResult]) -> ValidationSummary:
    return ValidationSummary(
        total=len(results),
        passed=sum(1 for item in results if item.status == "passed"),
        failed=sum(1 for item in results if item.status == "failed"),
        skipped=sum(1 for item in results if item.status == "skipped"),
        errored=sum(1 for item in results if item.status == "error"),
    )


def validation_findings(results: list[ValidationResult]) -> list[ProfileFinding]:
    """Failed validations belong in the findings list so one panel shows every issue."""
    return [
        ProfileFinding(
            severity=item.severity if item.severity in {"info", "warning", "critical"} else "warning",
            column=item.column,
            message=f"Validation '{item.rule_type}' failed: {item.message}",
        )
        for item in results
        if item.status == "failed"
    ]


def suggest_rules(columns: list[ColumnProfile], row_count: int) -> list[DataQualityRule]:
    """Starter rules derived from the profile, offered to the analyst for review."""
    suggestions: list[DataQualityRule] = []
    for column in columns:
        if column.null_count == 0 and row_count > 0:
            suggestions.append(
                DataQualityRule(
                    id=f"suggest_not_null_{column.name}",
                    rule_type="not_null",
                    column=column.name,
                    severity="warning",
                    description=f"'{column.name}' is complete today; keep it that way.",
                )
            )
        if row_count > 1 and column.distinct_count == row_count - column.null_count:
            suggestions.append(
                DataQualityRule(
                    id=f"suggest_unique_{column.name}",
                    rule_type="unique",
                    column=column.name,
                    severity="warning",
                    description=f"'{column.name}' is currently unique and looks like a key.",
                )
            )
        if (
            is_numeric_type(column.data_type)
            and column.min is not None
            and column.max is not None
            and isinstance(column.min, int | float)
            and isinstance(column.max, int | float)
        ):
            suggestions.append(
                DataQualityRule(
                    id=f"suggest_range_{column.name}",
                    rule_type="range",
                    column=column.name,
                    params={"min": float(column.min), "max": float(column.max)},
                    severity="info",
                    description=f"Observed range for '{column.name}'; adjust to the business range.",
                )
            )
        if (
            column.top_values
            and column.distinct_count <= 20
            and not is_numeric_type(column.data_type)
            and not is_temporal_type(column.data_type)
        ):
            suggestions.append(
                DataQualityRule(
                    id=f"suggest_accepted_{column.name}",
                    rule_type="accepted_values",
                    column=column.name,
                    params={"values": [str(item.value) for item in column.top_values]},
                    severity="warning",
                    description=f"'{column.name}' has few distinct values; pin the allowed set.",
                )
            )
    return suggestions[:24]


def _result(
    rule: DataQualityRule,
    rule_id: str,
    passed: bool,
    expected: str,
    observed: str,
    message: str,
) -> ValidationResult:
    return ValidationResult(
        rule_id=rule_id,
        rule_type=rule.rule_type,
        column=rule.column,
        status="passed" if passed else "failed",
        severity=rule.severity,
        expected=expected,
        observed=observed,
        message=message,
    )


def _skipped(rule: DataQualityRule, rule_id: str, message: str) -> ValidationResult:
    return ValidationResult(
        rule_id=rule_id,
        rule_type=rule.rule_type,
        column=rule.column,
        status="skipped",
        severity=rule.severity,
        message=message,
    )


def _expected_text(rule: DataQualityRule) -> str:
    if rule.rule_type == "accepted_values":
        values = rule.params.get("values") or []
        return f"values in {list(values)[:8]}"
    if rule.rule_type == "range":
        return f"between {rule.params.get('min')} and {rule.params.get('max')}"
    if rule.rule_type == "regex":
        return f"matches /{rule.params.get('pattern')}/"
    if rule.rule_type == "max_length":
        return f"length <= {rule.params.get('max')}"
    if rule.rule_type == "type_consistency":
        return f"castable to {rule.params.get('target_type')}"
    if rule.rule_type == "freshness":
        return f"newest value within {rule.params.get('max_age_days')} day(s)"
    if rule.rule_type == "no_duplicate_rows":
        return "no fully duplicated rows"
    return "no violations"


def _message(rule: DataQualityRule, violations: int, row_count: int) -> str:
    target = f"Column '{rule.column}'" if rule.column else "Source"
    if violations == 0:
        return f"{target} satisfies the {rule.rule_type.replace('_', ' ')} rule."
    if rule.rule_type == "freshness":
        return f"{target} has no value newer than the freshness window."
    share = f" ({violations / row_count:.1%} of rows)" if row_count else ""
    return f"{target} has {violations} row(s) breaking the {rule.rule_type.replace('_', ' ')} rule{share}."


def _quote_identifier(identifier: str, dialect: str) -> str:
    if dialect == "sql_server":
        return f"[{identifier.replace(']', ']]')}]"
    return f'"{identifier.replace(chr(34), chr(34) + chr(34))}"'


def _quote_literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _cast_text(column: str, dialect: str) -> str:
    if dialect == "sql_server":
        return f"CAST({column} AS NVARCHAR(MAX))"
    if dialect == "postgresql":
        return f"CAST({column} AS TEXT)"
    return f"CAST({column} AS VARCHAR)"


def _length_expression(column: str, dialect: str) -> str:
    if dialect == "sql_server":
        return f"LEN(CAST({column} AS NVARCHAR(MAX)))"
    return f"LENGTH({_cast_text(column, dialect)})"


def _timestamp_literal(value: str, dialect: str) -> str:
    if dialect == "sql_server":
        return f"CAST('{value}' AS DATETIME2)"
    return f"CAST('{value}' AS TIMESTAMP)"


def _regex_predicate(column: str, pattern: str, dialect: str) -> str | None:
    literal = _quote_literal(pattern)
    if dialect == "postgresql":
        return f"CAST({column} AS TEXT) ~ {literal}"
    if dialect == "duckdb":
        return f"regexp_matches(CAST({column} AS VARCHAR), {literal})"
    # SQL Server has no regular expression operator; the engine reports this as skipped.
    return None


def _castable_predicate(column: str, target_type: str, dialect: str) -> str | None:
    if dialect in {"duckdb", "sql_server"}:
        sql_type = {
            "numeric": "DOUBLE" if dialect == "duckdb" else "FLOAT",
            "integer": "BIGINT",
            "date": "DATE",
            "boolean": "BOOLEAN" if dialect == "duckdb" else "BIT",
        }.get(target_type)
        if sql_type is None:
            return None
        return f"TRY_CAST({column} AS {sql_type}) IS NOT NULL"

    if dialect == "postgresql":
        text = _cast_text(column, dialect)
        patterns = {
            "numeric": r"^-?[0-9]+(\.[0-9]+)?$",
            "integer": r"^-?[0-9]+$",
            "date": r"^\d{4}-\d{2}-\d{2}",
            "boolean": r"^(true|false|t|f|0|1|yes|no)$",
        }
        pattern = patterns.get(target_type)
        if pattern is None:
            return None
        operator = "~*" if target_type == "boolean" else "~"
        return f"{text} {operator} {_quote_literal(pattern)}"

    return None


def valid_regex(pattern: str) -> bool:
    try:
        re.compile(pattern)
    except re.error:
        return False
    return True


rule_engine = RuleEngine()
