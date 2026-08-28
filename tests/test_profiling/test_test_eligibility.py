"""Only columns compatible with a test may be offered for it."""

from src.analysis import test_eligibility
from src.models.schemas import ProfileSchemaColumn


def _columns(*pairs: tuple[str, str]) -> list[ProfileSchemaColumn]:
    return [ProfileSchemaColumn(name=name, data_type=data_type) for name, data_type in pairs]


def _roles(result, test_type: str) -> dict[str, list[str]]:
    test = next(item for item in result.tests if item.test_type == test_type)
    return {role.role: role.columns for role in test.roles}


def test_correlation_offers_only_continuous_numeric_columns():
    result = test_eligibility.evaluate(
        _columns(("revenue", "DOUBLE"), ("units", "BIGINT"), ("region", "VARCHAR")),
        {"revenue": 500, "units": 300, "region": 4},
    )
    roles = _roles(result, "pearson-correlation")
    assert set(roles["x_column"]) == {"revenue", "units"}
    assert "region" not in roles["x_column"]


def test_chi_square_offers_only_categorical_columns():
    result = test_eligibility.evaluate(
        _columns(("revenue", "DOUBLE"), ("region", "VARCHAR"), ("segment", "VARCHAR")),
        {"revenue": 500, "region": 4, "segment": 3},
    )
    roles = _roles(result, "chi-square-independence")
    assert set(roles["x_column"]) == {"region", "segment"}
    assert "revenue" not in roles["x_column"]


def test_t_test_group_column_needs_exactly_two_groups():
    result = test_eligibility.evaluate(
        _columns(("score", "DOUBLE"), ("gender", "VARCHAR"), ("region", "VARCHAR")),
        {"score": 400, "gender": 2, "region": 8},
    )
    roles = _roles(result, "independent-t-test")
    assert roles["group_column"] == ["gender"]
    assert roles["value_column"] == ["score"]


def test_anova_group_column_accepts_more_than_two_groups():
    result = test_eligibility.evaluate(
        _columns(("score", "DOUBLE"), ("region", "VARCHAR")),
        {"score": 400, "region": 8},
    )
    roles = _roles(result, "one-way-anova")
    assert roles["group_column"] == ["region"]


def test_a_high_cardinality_identifier_is_not_a_grouping_column():
    result = test_eligibility.evaluate(
        _columns(("score", "DOUBLE"), ("customer_id", "VARCHAR")),
        {"score": 400, "customer_id": 5000},
    )
    roles = _roles(result, "one-way-anova")
    assert "customer_id" not in roles["group_column"]


def test_a_test_with_no_eligible_column_is_marked_unrunnable():
    result = test_eligibility.evaluate(_columns(("note", "VARCHAR")), {"note": 900})
    pearson = next(item for item in result.tests if item.test_type == "pearson-correlation")
    assert pearson.runnable is False
    assert "No column satisfies" in pearson.reason


def test_a_complex_type_is_never_offered():
    result = test_eligibility.evaluate(_columns(("shape", "GEOMETRY"), ("area", "DOUBLE")), {"area": 50})
    roles = _roles(result, "chi-square-independence")
    assert "shape" not in roles["x_column"]


def test_correlation_needs_two_distinct_eligible_columns():
    result = test_eligibility.evaluate(_columns(("revenue", "DOUBLE"),), {"revenue": 500})
    pearson = next(item for item in result.tests if item.test_type == "pearson-correlation")
    assert pearson.runnable is False
