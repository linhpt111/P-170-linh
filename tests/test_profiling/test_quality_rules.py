"""Rule engine: profile-derived rules, pushdown rules, and the skip paths."""

from src.models.schemas import ColumnProfile, DataQualityRule
from src.profiling.quality_rules import (
    RuleContext,
    build_violation_query,
    rule_engine,
    rule_key,
    suggest_rules,
    summarize,
    validation_findings,
)


def _column(name: str, **overrides) -> ColumnProfile:
    defaults = {
        "name": name,
        "data_type": "VARCHAR",
        "null_count": 0,
        "distinct_count": 10,
        "null_ratio": 0.0,
        "distinct_ratio": 1.0,
    }
    defaults.update(overrides)
    return ColumnProfile(**defaults)


def _context(columns: list[ColumnProfile], row_count: int = 10, dialect: str = "duckdb") -> RuleContext:
    return RuleContext(
        row_count=row_count,
        columns={column.name: column for column in columns},
        table_reference='"profile_data"',
        dialect=dialect,
        all_column_names=[column.name for column in columns],
    )


def test_not_null_rule_fails_when_column_has_nulls():
    columns = [_column("email", null_count=3, null_ratio=0.3)]
    results = rule_engine.evaluate(
        [DataQualityRule(id="r1", rule_type="not_null", column="email")],
        _context(columns),
    )
    assert results[0].status == "failed"
    assert "3 null value(s)" in results[0].observed


def test_not_null_rule_passes_on_a_complete_column():
    results = rule_engine.evaluate(
        [DataQualityRule(id="r1", rule_type="not_null", column="email")],
        _context([_column("email")]),
    )
    assert results[0].status == "passed"


def test_max_null_ratio_compares_against_the_configured_threshold():
    columns = [_column("city", null_count=2, null_ratio=0.2)]
    rule = DataQualityRule(id="r1", rule_type="max_null_ratio", column="city", params={"threshold": 0.1})
    assert rule_engine.evaluate([rule], _context(columns))[0].status == "failed"

    rule.params = {"threshold": 0.5}
    assert rule_engine.evaluate([rule], _context(columns))[0].status == "passed"


def test_unique_rule_counts_duplicates_from_the_profile():
    columns = [_column("order_id", distinct_count=7)]
    results = rule_engine.evaluate(
        [DataQualityRule(id="r1", rule_type="unique", column="order_id")],
        _context(columns, row_count=10),
    )
    assert results[0].status == "failed"
    assert "3 duplicate value(s)" in results[0].observed


def test_min_row_count_is_a_table_level_rule():
    rule = DataQualityRule(id="r1", rule_type="min_row_count", params={"min": 50})
    assert rule_engine.evaluate([rule], _context([], row_count=10))[0].status == "failed"
    assert rule_engine.evaluate([rule], _context([], row_count=100))[0].status == "passed"


def test_pushdown_rule_uses_the_precomputed_count_for_its_key():
    rule = DataQualityRule(
        id="r1",
        rule_type="accepted_values",
        column="status",
        params={"values": ["open", "closed"]},
    )
    counts = {rule_key(rule): 4}
    results = rule_engine.evaluate([rule], _context([_column("status")]), lambda key: counts.get(key))
    assert results[0].status == "failed"
    assert results[0].observed == "4 violating row(s)"


def test_pushdown_rule_is_skipped_when_the_executor_returned_nothing():
    rule = DataQualityRule(id="r1", rule_type="accepted_values", column="status", params={"values": ["a"]})
    results = rule_engine.evaluate([rule], _context([_column("status")]), lambda key: None)
    assert results[0].status == "skipped"


def test_rule_on_an_unprofiled_column_is_skipped_not_failed():
    rule = DataQualityRule(id="r1", rule_type="accepted_values", column="ghost", params={"values": ["a"]})
    results = rule_engine.evaluate([rule], _context([_column("status")]), lambda key: 0)
    assert results[0].status == "skipped"
    assert "not in the profiled scope" in results[0].message


def test_disabled_rules_are_not_evaluated():
    rule = DataQualityRule(id="r1", rule_type="not_null", column="email", enabled=False)
    assert rule_engine.evaluate([rule], _context([_column("email")])) == []


def test_sql_server_cannot_express_a_regex_rule():
    context = _context([_column("code")], dialect="sql_server")
    rule = DataQualityRule(id="r1", rule_type="regex", column="code", params={"pattern": "^A"})
    assert build_violation_query(rule, context) is None
    assert rule_engine.evaluate([rule], context, lambda key: 0)[0].status == "skipped"


def test_accepted_values_literals_are_escaped():
    context = _context([_column("name")])
    rule = DataQualityRule(
        id="r1",
        rule_type="accepted_values",
        column="name",
        params={"values": ["O'Brien"]},
    )
    sql = build_violation_query(rule, context)
    assert "'O''Brien'" in sql


def test_summary_and_findings_reflect_each_status():
    results = rule_engine.evaluate(
        [
            DataQualityRule(id="ok", rule_type="not_null", column="email"),
            DataQualityRule(id="bad", rule_type="not_null", column="city"),
        ],
        _context([_column("email"), _column("city", null_count=1, null_ratio=0.1)]),
    )
    summary = summarize(results)
    assert (summary.total, summary.passed, summary.failed) == (2, 1, 1)

    findings = validation_findings(results)
    assert len(findings) == 1
    assert findings[0].column == "city"


def test_suggested_rules_come_from_what_the_profile_observed():
    columns = [
        _column("order_id", distinct_count=10),
        _column("status", distinct_count=2),
    ]
    suggestions = suggest_rules(columns, row_count=10)
    kinds = {(rule.rule_type, rule.column) for rule in suggestions}
    assert ("not_null", "order_id") in kinds
    assert ("unique", "order_id") in kinds
