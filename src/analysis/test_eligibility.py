"""Which columns each hypothesis test is allowed to run on.

A Pearson correlation over a category code, or an ANOVA grouped by a unique id,
produces a number that means nothing. Rather than let the test fail at run time,
the platform narrows the choices up front: every role in every test advertises
the columns that satisfy it, and the UI only offers those.
"""

from __future__ import annotations

from dataclasses import dataclass

from src.models.schemas import (
    ProfileSchemaColumn,
    TestColumnEligibility,
    TestEligibility,
    TestEligibilityResult,
)
from src.profiling.metrics import is_complex_type, is_numeric_type, is_temporal_type

# A column with more distinct values than this is a poor grouping variable.
MAX_GROUP_CARDINALITY = 20
MIN_GROUP_CARDINALITY = 2
# A numeric column is a code rather than a measure only when its values repeat
# across the table. A balance with a distinct value on nearly every row is a
# measurement, however few rows there happen to be.
MAX_NUMERIC_GROUP_RATIO = 0.5


@dataclass(frozen=True)
class ColumnFacts:
    name: str
    data_type: str
    distinct_count: int | None = None
    row_count: int = 0

    @property
    def numeric(self) -> bool:
        return is_numeric_type(self.data_type)

    @property
    def temporal(self) -> bool:
        return is_temporal_type(self.data_type)

    @property
    def complex(self) -> bool:
        return is_complex_type(self.data_type)

    @property
    def categorical(self) -> bool:
        """A column whose values form a small set of groups.

        Cardinality decides this, not the storage type: a free-text note and a
        customer id are both VARCHAR, and neither is a category worth testing.
        """
        if self.complex:
            return False
        return self._within_group_cardinality()

    @property
    def groupable(self) -> bool:
        return self.categorical

    @property
    def continuous(self) -> bool:
        """Numeric and varied enough for a mean or a correlation to be meaningful."""
        if not self.numeric:
            return False
        if self.distinct_count is None:
            return True
        return self.distinct_count > MIN_GROUP_CARDINALITY

    @property
    def unique_per_row(self) -> bool:
        """One distinct value per row: an identifier, whatever its type.

        On a small sample every column can look low-cardinality, so absolute
        counts alone are not enough to separate a category from a key.
        """
        if self.distinct_count is None or self.row_count <= MIN_GROUP_CARDINALITY:
            return False
        return self.distinct_count >= self.row_count

    def _within_group_cardinality(self) -> bool:
        if self.unique_per_row:
            return False
        if self.distinct_count is None:
            # Unknown cardinality: allow text, hold back numerics that are probably measures.
            return not self.numeric
        if not MIN_GROUP_CARDINALITY <= self.distinct_count <= MAX_GROUP_CARDINALITY:
            return False
        if self.numeric and self.row_count:
            return self.distinct_count / self.row_count <= MAX_NUMERIC_GROUP_RATIO
        return True


TEST_DEFINITIONS: list[dict[str, object]] = [
    {
        "test_type": "pearson-correlation",
        "title": "Pearson correlation",
        "roles": [
            {"role": "x_column", "label": "X column", "requirement": "numeric", "kind": "continuous"},
            {"role": "y_column", "label": "Y column", "requirement": "numeric", "kind": "continuous"},
        ],
    },
    {
        "test_type": "spearman-correlation",
        "title": "Spearman correlation",
        "roles": [
            {"role": "x_column", "label": "X column", "requirement": "numeric or ordered", "kind": "continuous"},
            {"role": "y_column", "label": "Y column", "requirement": "numeric or ordered", "kind": "continuous"},
        ],
    },
    {
        "test_type": "independent-t-test",
        "title": "Independent t-test",
        "roles": [
            {"role": "value_column", "label": "Value column", "requirement": "numeric", "kind": "continuous"},
            {
                "role": "group_column",
                "label": "Group column",
                "requirement": "categorical with exactly 2 groups",
                "kind": "two_groups",
            },
        ],
    },
    {
        "test_type": "chi-square-independence",
        "title": "Chi-square independence",
        "roles": [
            {"role": "x_column", "label": "First category", "requirement": "categorical", "kind": "categorical"},
            {"role": "y_column", "label": "Second category", "requirement": "categorical", "kind": "categorical"},
        ],
    },
    {
        "test_type": "one-way-anova",
        "title": "One-way ANOVA",
        "roles": [
            {"role": "value_column", "label": "Value column", "requirement": "numeric", "kind": "continuous"},
            {
                "role": "group_column",
                "label": "Group column",
                "requirement": "categorical with 2 or more groups",
                "kind": "categorical",
            },
        ],
    },
]


def build_column_facts(
    columns: list[ProfileSchemaColumn] | list[dict[str, object]],
    distinct_counts: dict[str, int] | None = None,
    row_count: int = 0,
) -> list[ColumnFacts]:
    counts = distinct_counts or {}
    facts: list[ColumnFacts] = []
    for column in columns:
        if isinstance(column, ProfileSchemaColumn):
            name, data_type = column.name, column.data_type
        else:
            name = str(column.get("name") or "")
            data_type = str(column.get("data_type") or "")
        if not name:
            continue
        facts.append(
            ColumnFacts(
                name=name,
                data_type=data_type,
                distinct_count=counts.get(name),
                row_count=row_count,
            )
        )
    return facts


def eligible_columns(facts: list[ColumnFacts], kind: str) -> list[str]:
    if kind == "continuous":
        return [fact.name for fact in facts if fact.continuous]
    if kind == "categorical":
        return [fact.name for fact in facts if fact.categorical]
    if kind == "two_groups":
        return [
            fact.name
            for fact in facts
            if fact.groupable and (fact.distinct_count is None or fact.distinct_count == 2)
        ]
    if kind == "numeric":
        return [fact.name for fact in facts if fact.numeric]
    return [fact.name for fact in facts]


def evaluate(
    columns: list[ProfileSchemaColumn] | list[dict[str, object]],
    distinct_counts: dict[str, int] | None = None,
    source_name: str = "",
    row_count: int = 0,
) -> TestEligibilityResult:
    facts = build_column_facts(columns, distinct_counts, row_count)
    tests: list[TestEligibility] = []

    for definition in TEST_DEFINITIONS:
        roles: list[TestColumnEligibility] = []
        runnable = True
        blocking: list[str] = []

        for role in definition["roles"]:  # type: ignore[index]
            candidates = eligible_columns(facts, str(role["kind"]))
            roles.append(
                TestColumnEligibility(
                    role=str(role["role"]),
                    label=str(role["label"]),
                    requirement=str(role["requirement"]),
                    columns=candidates,
                )
            )
            if not candidates:
                runnable = False
                blocking.append(str(role["requirement"]))

        # A pairwise test also needs two different columns to choose between.
        if runnable and len(roles) == 2 and roles[0].role in {"x_column"} and roles[1].role in {"y_column"}:
            if len(set(roles[0].columns) | set(roles[1].columns)) < 2:
                runnable = False
                blocking.append("two distinct eligible columns")

        tests.append(
            TestEligibility(
                test_type=str(definition["test_type"]),
                title=str(definition["title"]),
                runnable=runnable,
                reason=(
                    "Every role has at least one compatible column."
                    if runnable
                    else f"No column satisfies: {', '.join(dict.fromkeys(blocking))}."
                ),
                roles=roles,
            )
        )

    return TestEligibilityResult(source_name=source_name, tests=tests)


def distinct_counts_from_profile(columns: list[object]) -> dict[str, int]:
    """Pull distinct counts off a profiled column list without importing its type."""
    counts: dict[str, int] = {}
    for column in columns:
        name = getattr(column, "name", None)
        distinct = getattr(column, "distinct_count", None)
        if name and distinct is not None:
            counts[str(name)] = int(distinct)
    return counts
