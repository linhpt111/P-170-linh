"""Trino query builder for database query pushdown.

Trino's SQL is close enough to PostgreSQL that most profiling statements are
reused verbatim: identifiers are double-quoted, LIMIT is supported, and
stddev_samp / corr / COUNT(DISTINCT ...) all exist.

The one statement that has to differ is the quantile query. Trino does not
support the SQL-standard `percentile_cont(...) WITHIN GROUP (ORDER BY ...)`
aggregate, so `approx_percentile` is used instead.
"""

from src.profiling.query_builders.postgresql import PostgreSQLQueryBuilder


class TrinoQueryBuilder(PostgreSQLQueryBuilder):
    def quantile_query(
        self,
        table_name: str,
        column_name: str,
        schema_name: str | None = None,
    ) -> str:
        column = self.quote_identifier(column_name)
        table = self.table_reference(table_name, schema_name)
        # approx_percentile needs a numeric argument; CAST keeps integer columns valid.
        value = f"CAST({column} AS DOUBLE)"
        return (
            f"SELECT approx_percentile({value}, 0.25), "
            f"approx_percentile({value}, 0.5), "
            f"approx_percentile({value}, 0.75) "
            f"FROM {table} WHERE {column} IS NOT NULL"
        )
