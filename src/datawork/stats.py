"""Column statistics for the data grid header and the Inspector.

Two depths over the same table. `header_stats` is what the grid draws above each
column — distinct count, mean and a small histogram or top values — so it stays
to one or two aggregate queries per column. `inspect` is the Inspector: full
per-type statistics, a health score and the list of problems worth fixing, each
with SQL that shows or fixes it.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import duckdb

from src.datawork.engine import quote_ident, sql_literal, to_json_value
from src.models.datawork import (
    ColumnHeaderStats,
    ColumnInspection,
    DataProblem,
    DatasetInspection,
    FrequentValue,
    HealthScore,
    HistogramBin,
)

HISTOGRAM_BINS = 12
TOP_VALUES = 5
INSPECT_TOP_VALUES = 10
MAX_STATS_COLUMNS = 200
APPROXIMATE_ABOVE_ROWS = 2_000_000
TEXT_TYPE_ISSUE_RATIO = 0.9


def header_stats(cursor: duckdb.DuckDBPyConnection, table: str, columns: list[dict[str, str]]) -> list[ColumnHeaderStats]:
    total = int(cursor.execute(f"SELECT count(*) FROM {quote_ident(table)}").fetchone()[0])
    distinct = "approx_count_distinct" if total > APPROXIMATE_ABOVE_ROWS else "count"
    results = []
    for column in columns[:MAX_STATS_COLUMNS]:
        name, kind = column["name"], column["kind"]
        ident = quote_ident(name)
        mean_expr = f"avg(CAST({ident} AS DOUBLE))" if kind == "numeric" else "NULL"
        distinct_expr = f"{distinct}(DISTINCT {ident})" if distinct == "count" else f"approx_count_distinct({ident})"
        try:
            unique_count, non_null, mean = cursor.execute(
                f"SELECT {distinct_expr}, count({ident}), {mean_expr} FROM {quote_ident(table)}"
            ).fetchone()
        except duckdb.Error:
            results.append(ColumnHeaderStats(name=name, type=column["type"], kind=kind))
            continue
        stats = ColumnHeaderStats(
            name=name,
            type=column["type"],
            kind=kind,
            unique_count=int(unique_count or 0),
            null_count=total - int(non_null or 0),
            mean=to_json_value(mean),
        )
        if kind in {"numeric", "date"}:
            stats.histogram = _histogram(cursor, table, name, kind)
        if kind in {"text", "boolean"} or (kind == "numeric" and stats.unique_count <= 2):
            stats.top_values = _top_values(cursor, table, name, total, TOP_VALUES)
        results.append(stats)
    return results


def inspect(cursor: duckdb.DuckDBPyConnection, dataset_id: str, table: str, columns: list[dict[str, str]], size_bytes: int) -> DatasetInspection:
    qtable = quote_ident(table)
    total = int(cursor.execute(f"SELECT count(*) FROM {qtable}").fetchone()[0])
    try:
        distinct_rows = int(cursor.execute(f"SELECT count(*) FROM (SELECT DISTINCT * FROM {qtable})").fetchone()[0])
        duplicate_rows = total - distinct_rows
    except duckdb.Error:
        duplicate_rows = 0

    inspected: list[ColumnInspection] = []
    problems: list[DataProblem] = []
    type_counts: dict[str, int] = {}
    missing_cells = 0
    consistency_penalty = 0.0

    for column in columns[:MAX_STATS_COLUMNS]:
        detail, column_problems, penalty = _inspect_column(cursor, table, column, total)
        inspected.append(detail)
        problems.extend(column_problems)
        type_counts[detail.kind] = type_counts.get(detail.kind, 0) + 1
        missing_cells += detail.null_count
        consistency_penalty += penalty

    if duplicate_rows:
        problems.insert(
            0,
            DataProblem(
                id="duplicates",
                type="duplicates",
                severity="high" if total and duplicate_rows / total > 0.05 else "medium",
                title=f"{duplicate_rows:,} duplicate rows",
                detail=f"{_pct(duplicate_rows, total)} of rows repeat another row exactly.",
                count=duplicate_rows,
                fix_sql=f"CREATE TABLE {quote_ident(table + '_dedup')} AS SELECT DISTINCT * FROM {qtable};",
            ),
        )

    cells = total * max(len(columns), 1)
    completeness = 100 if not cells else round(100 * (1 - missing_cells / cells))
    uniqueness = 100 if not total else round(100 * (1 - duplicate_rows / total))
    consistency = max(0, round(100 - 100 * consistency_penalty / max(len(columns), 1)))
    score = round(0.4 * completeness + 0.3 * uniqueness + 0.3 * consistency)
    severity_rank = {"high": 0, "medium": 1, "low": 2}
    problems.sort(key=lambda item: (severity_rank[item.severity], -item.count))

    return DatasetInspection(
        dataset_id=dataset_id,
        table_name=table,
        row_count=total,
        column_count=len(columns),
        size_bytes=size_bytes,
        missing_cells=missing_cells,
        duplicate_rows=duplicate_rows,
        health=HealthScore(score=score, completeness=completeness, uniqueness=uniqueness, consistency=consistency),
        type_counts=type_counts,
        columns=inspected,
        problems=problems,
    )


def _inspect_column(cursor, table: str, column: dict[str, str], total: int) -> tuple[ColumnInspection, list[DataProblem], float]:
    name, kind = column["name"], column["kind"]
    ident, qtable = quote_ident(name), quote_ident(table)
    unique_count, non_null = cursor.execute(
        f"SELECT count(DISTINCT {ident}), count({ident}) FROM {qtable}"
    ).fetchone()
    unique_count, non_null = int(unique_count or 0), int(non_null or 0)
    null_count = total - non_null
    detail = ColumnInspection(
        name=name,
        type=column["type"],
        kind=kind,
        unique_count=unique_count,
        null_count=null_count,
        null_percentage=round(100 * null_count / total, 2) if total else 0,
        cardinality=round(unique_count / non_null, 4) if non_null else 0,
    )
    problems: list[DataProblem] = []
    penalty = 0.0

    if kind == "numeric":
        _numeric_details(cursor, table, name, detail)
        detail.histogram = _histogram(cursor, table, name, kind)
        if detail.outliers:
            problems.append(
                DataProblem(
                    id=f"outliers:{name}",
                    type="outliers",
                    severity="low",
                    column=name,
                    title=f"{detail.outliers:,} outliers in {name}",
                    detail="Values outside 1.5 × IQR of the middle half of the data.",
                    count=detail.outliers,
                    fix_sql=_outlier_sql(table, name, detail.q1, detail.q3),
                )
            )
    elif kind == "date":
        low, high = cursor.execute(f"SELECT min({ident}), max({ident}) FROM {qtable}").fetchone()
        detail.min, detail.max = to_json_value(low), to_json_value(high)
        detail.min_date, detail.max_date = detail.min, detail.max
        if low is not None and high is not None:
            try:
                detail.date_range_days = int(
                    cursor.execute(
                        f"SELECT date_diff('day', CAST(min({ident}) AS DATE), CAST(max({ident}) AS DATE)) FROM {qtable}"
                    ).fetchone()[0]
                )
            except duckdb.Error:
                detail.date_range_days = None
        detail.histogram = _histogram(cursor, table, name, kind)
    elif kind == "boolean":
        true_count, false_count = cursor.execute(
            f"SELECT count(*) FILTER (WHERE {ident}), count(*) FILTER (WHERE NOT {ident}) FROM {qtable}"
        ).fetchone()
        detail.true_count, detail.false_count = int(true_count), int(false_count)
    elif kind == "text":
        text_problems, penalty = _text_details(cursor, table, name, detail, non_null)
        problems.extend(text_problems)

    if kind in {"text", "boolean", "numeric", "date"}:
        detail.top_values = _top_values(cursor, table, name, total, INSPECT_TOP_VALUES)

    if null_count:
        share = null_count / total if total else 0
        problems.append(
            DataProblem(
                id=f"nulls:{name}",
                type="nulls",
                severity="high" if share > 0.5 else "medium" if share > 0.1 else "low",
                column=name,
                title=f"{null_count:,} missing values in {name}",
                detail=f"{_pct(null_count, total)} of {name} is empty.",
                count=null_count,
                fix_sql=f"SELECT * FROM {qtable} WHERE {ident} IS NULL;",
            )
        )
    if total > 1 and non_null and unique_count == 1:
        problems.append(
            DataProblem(
                id=f"constant:{name}",
                type="constant",
                severity="low",
                column=name,
                title=f"{name} has a single value",
                detail="Every non-empty row holds the same value, so the column carries no information.",
                count=non_null,
                fix_sql=f"SELECT DISTINCT {ident} FROM {qtable};",
            )
        )

    detail.suggested_queries = _suggested_queries(table, name, kind)
    return detail, problems, penalty


def _numeric_details(cursor, table: str, name: str, detail: ColumnInspection) -> None:
    ident, qtable = quote_ident(name), quote_ident(table)
    value = f"CAST({ident} AS DOUBLE)"
    row = cursor.execute(
        f"""
        SELECT min({value}), max({value}), avg({value}), median({value}), stddev_samp({value}),
               quantile_cont({value}, 0.25), quantile_cont({value}, 0.75)
        FROM {qtable} WHERE isfinite({value})
        """
    ).fetchone()
    detail.min, detail.max, detail.mean, detail.median, detail.std, detail.q1, detail.q3 = (
        to_json_value(item) for item in row
    )
    if detail.q1 is not None and detail.q3 is not None:
        iqr = detail.q3 - detail.q1
        low, high = detail.q1 - 1.5 * iqr, detail.q3 + 1.5 * iqr
        detail.outliers = int(
            cursor.execute(
                f"SELECT count(*) FROM {qtable} WHERE {value} < ? OR {value} > ?",
                [low, high],
            ).fetchone()[0]
        )


def _text_details(cursor, table: str, name: str, detail: ColumnInspection, non_null: int) -> tuple[list[DataProblem], float]:
    ident, qtable = quote_ident(name), quote_ident(table)
    text = f"CAST({ident} AS VARCHAR)"
    row = cursor.execute(
        f"""
        SELECT avg(length({text})), min(length({text})), max(length({text})),
               count(*) FILTER (WHERE {text} = ''),
               count(*) FILTER (WHERE {text} <> trim({text})),
               count(*) FILTER (WHERE trim({text}) <> '' AND TRY_CAST({text} AS DOUBLE) IS NOT NULL),
               count(*) FILTER (WHERE trim({text}) <> '' AND TRY_CAST({text} AS TIMESTAMP) IS NOT NULL),
               min({text}), max({text})
        FROM {qtable}
        """
    ).fetchone()
    avg_len, min_len, max_len, empty, padded, numeric_like, date_like, low, high = row
    detail.avg_length = round(float(avg_len), 2) if avg_len is not None else None
    detail.min_length = int(min_len) if min_len is not None else None
    detail.max_length = int(max_len) if max_len is not None else None
    detail.empty_strings = int(empty or 0)
    detail.min, detail.max = to_json_value(low), to_json_value(high)

    problems: list[DataProblem] = []
    penalty = 0.0
    filled = max(non_null - int(empty or 0), 1)
    if non_null and numeric_like / filled >= TEXT_TYPE_ISSUE_RATIO:
        bad = filled - int(numeric_like)
        problems.append(
            DataProblem(
                id=f"type:{name}:numeric",
                type="type_issue",
                severity="medium",
                column=name,
                title=f"{name} holds numbers stored as text",
                detail=f"{_pct(int(numeric_like), filled)} of values parse as numbers"
                + (f"; {bad:,} do not." if bad else "."),
                count=bad,
                examples=_non_matching_examples(cursor, table, name, "DOUBLE"),
                fix_sql=f"SELECT TRY_CAST({ident} AS DOUBLE) AS {quote_ident(name)}, * EXCLUDE ({ident}) FROM {qtable};",
            )
        )
        penalty += 0.5
    elif non_null and date_like / filled >= TEXT_TYPE_ISSUE_RATIO:
        bad = filled - int(date_like)
        problems.append(
            DataProblem(
                id=f"type:{name}:date",
                type="type_issue",
                severity="medium",
                column=name,
                title=f"{name} holds dates stored as text",
                detail=f"{_pct(int(date_like), filled)} of values parse as dates"
                + (f"; {bad:,} do not." if bad else "."),
                count=bad,
                examples=_non_matching_examples(cursor, table, name, "TIMESTAMP"),
                fix_sql=f"SELECT TRY_CAST({ident} AS TIMESTAMP) AS {quote_ident(name)}, * EXCLUDE ({ident}) FROM {qtable};",
            )
        )
        penalty += 0.5
    if padded:
        problems.append(
            DataProblem(
                id=f"whitespace:{name}",
                type="whitespace",
                severity="low",
                column=name,
                title=f"{int(padded):,} values in {name} have extra spaces",
                detail="Leading or trailing spaces make equal values compare as different.",
                count=int(padded),
                examples=_padded_examples(cursor, table, name),
                fix_sql=f"UPDATE {qtable} SET {ident} = trim({ident}) WHERE {ident} <> trim({ident});",
            )
        )
        penalty += min(0.3, int(padded) / max(non_null, 1))
    if empty:
        problems.append(
            DataProblem(
                id=f"empty:{name}",
                type="empty_strings",
                severity="low",
                column=name,
                title=f"{int(empty):,} empty strings in {name}",
                detail="Blank text is not NULL, so it escapes missing-value checks.",
                count=int(empty),
                fix_sql=f"UPDATE {qtable} SET {ident} = NULL WHERE {ident} = '';",
            )
        )
        penalty += min(0.2, int(empty) / max(non_null, 1))
    return problems, penalty


def _histogram(cursor, table: str, name: str, kind: str) -> list[HistogramBin]:
    ident, qtable = quote_ident(name), quote_ident(table)
    value = f"CAST({ident} AS DOUBLE)" if kind == "numeric" else f"epoch(CAST({ident} AS TIMESTAMP))"
    try:
        low, high = cursor.execute(
            f"SELECT min({value}), max({value}) FROM {qtable} WHERE {ident} IS NOT NULL AND isfinite({value})"
        ).fetchone()
    except duckdb.Error:
        return []
    if low is None or high is None:
        return []
    if low == high:
        count = cursor.execute(f"SELECT count({ident}) FROM {qtable}").fetchone()[0]
        return [HistogramBin(start=_bin_edge(low, kind), end=_bin_edge(high, kind), count=int(count))]
    width = (high - low) / HISTOGRAM_BINS
    rows = cursor.execute(
        f"""
        SELECT least(CAST(floor(({value} - ?) / ?) AS INTEGER), ?) AS bucket, count(*)
        FROM {qtable}
        WHERE {ident} IS NOT NULL AND isfinite({value})
        GROUP BY bucket ORDER BY bucket
        """,
        [low, width, HISTOGRAM_BINS - 1],
    ).fetchall()
    counts = {int(bucket): int(count) for bucket, count in rows}
    return [
        HistogramBin(
            start=_bin_edge(low + index * width, kind),
            end=_bin_edge(low + (index + 1) * width, kind),
            count=counts.get(index, 0),
        )
        for index in range(HISTOGRAM_BINS)
    ]


def _bin_edge(value: float, kind: str) -> float | str:
    if kind == "date":
        return datetime.fromtimestamp(value, tz=UTC).isoformat()
    return round(float(value), 6)


def _top_values(cursor, table: str, name: str, total: int, limit: int) -> list[FrequentValue]:
    ident = quote_ident(name)
    rows = cursor.execute(
        f"""
        SELECT {ident} AS value, count(*) AS n FROM {quote_ident(table)}
        WHERE {ident} IS NOT NULL
        GROUP BY ALL ORDER BY n DESC, value LIMIT {int(limit)}
        """
    ).fetchall()
    return [
        FrequentValue(value=to_json_value(value), count=int(count), percentage=round(100 * count / total, 2) if total else 0)
        for value, count in rows
    ]


def _non_matching_examples(cursor, table: str, name: str, target: str) -> list[str]:
    text = f"CAST({quote_ident(name)} AS VARCHAR)"
    rows = cursor.execute(
        f"""
        SELECT DISTINCT {text} FROM {quote_ident(table)}
        WHERE trim({text}) <> '' AND TRY_CAST({text} AS {target}) IS NULL
        LIMIT 5
        """
    ).fetchall()
    return [str(row[0]) for row in rows]


def _padded_examples(cursor, table: str, name: str) -> list[str]:
    text = f"CAST({quote_ident(name)} AS VARCHAR)"
    rows = cursor.execute(
        f"SELECT DISTINCT {text} FROM {quote_ident(table)} WHERE {text} <> trim({text}) LIMIT 5"
    ).fetchall()
    return [repr(row[0]) for row in rows]


def _outlier_sql(table: str, name: str, q1: Any, q3: Any) -> str | None:
    if q1 is None or q3 is None:
        return None
    iqr = q3 - q1
    return (
        f"SELECT * FROM {quote_ident(table)}\n"
        f"WHERE {quote_ident(name)} < {q1 - 1.5 * iqr:.6g} OR {quote_ident(name)} > {q3 + 1.5 * iqr:.6g};"
    )


def _suggested_queries(table: str, name: str, kind: str) -> list[dict[str, str]]:
    ident, qtable = quote_ident(name), quote_ident(table)
    queries = [
        {
            "title": "Value distribution",
            "sql": f"SELECT {ident}, count(*) AS n\nFROM {qtable}\nGROUP BY ALL\nORDER BY n DESC\nLIMIT 50;",
        },
        {"title": "Rows with missing values", "sql": f"SELECT *\nFROM {qtable}\nWHERE {ident} IS NULL;"},
    ]
    if kind == "numeric":
        queries.insert(
            0,
            {
                "title": "Summary statistics",
                "sql": (
                    f"SELECT min({ident}) AS min, max({ident}) AS max, avg({ident}) AS mean,\n"
                    f"       median({ident}) AS median, stddev_samp({ident}) AS std\nFROM {qtable};"
                ),
            },
        )
    elif kind == "date":
        queries.insert(
            0,
            {
                "title": "Rows per month",
                "sql": (
                    f"SELECT date_trunc('month', {ident}) AS month, count(*) AS n\n"
                    f"FROM {qtable}\nGROUP BY ALL\nORDER BY month;"
                ),
            },
        )
    elif kind == "text":
        queries.append(
            {
                "title": "Search values",
                "sql": f"SELECT *\nFROM {qtable}\nWHERE {ident} ILIKE {sql_literal('%keyword%')};",
            }
        )
    return queries


def _pct(part: int, whole: int) -> str:
    if not whole:
        return "0%"
    value = 100 * part / whole
    return f"{value:.1f}%" if value < 10 else f"{value:.0f}%"
