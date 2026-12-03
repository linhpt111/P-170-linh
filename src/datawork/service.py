"""The data workspace: import tables, browse them, query them, export them.

Routes stay thin; everything that touches both the workspace DuckDB file and the
metadata repository goes through `DataworkService`, which keeps the two in step.
DuckDB is the source of truth for which tables exist — SQL can create or drop
tables directly — so every listing reconciles the metadata against it.
"""

from __future__ import annotations

import csv
import re
import time
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import duckdb
from fastapi import HTTPException

from src.datawork import remote
from src.datawork.engine import (
    DataworkEngine,
    column_kind,
    quote_ident,
    safe_table_name,
    sql_literal,
    to_json_rows,
)
from src.datawork.engine import (
    engine as default_engine,
)
from src.datawork.stats import header_stats, inspect
from src.models.datawork import (
    ColumnHeaderStats,
    Dataset,
    DatasetColumn,
    DatasetInspection,
    DatasetRows,
    QueryResult,
    SampleDataset,
    WorkspaceDataTree,
)
from src.storage.repository import repository as default_repository

CSV_EXTENSIONS = (".csv", ".tsv", ".txt", ".csv.gz", ".tsv.gz")
JSON_EXTENSIONS = (".json", ".jsonl", ".ndjson", ".json.gz", ".jsonl.gz")
SUPPORTED_UPLOAD_EXTENSIONS = (*CSV_EXTENSIONS, *JSON_EXTENSIONS, ".parquet", ".xlsx")
READ_ONLY_STATEMENTS = {"SELECT", "EXPLAIN"}
WRITE_STATEMENTS = {"CREATE", "DROP", "ALTER", "INSERT", "UPDATE", "DELETE", "MERGE_INTO", "MULTI", "COPY"}
MAX_UNPAGED_ROWS = 10_000
MAX_SEARCH_COLUMNS = 60
SAMPLES_DIR = Path(__file__).resolve().parents[2] / "dataset"

SAMPLE_DESCRIPTIONS = {
    "ecommerce_sales_analytics_5000": "5,000 online orders with products, prices, discounts and regions.",
    "student_performance_dataset": "Student demographics, study habits and exam scores.",
    "college_sleep_and_gpa": "Sleep, screen time and GPA reported by college students.",
}


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _statement_type(statement: Any) -> str:
    return str(statement.type).split(".")[-1].upper()


class DataworkService:
    def __init__(self, engine: DataworkEngine | None = None, repository=None) -> None:
        self.engine = engine or default_engine
        self.repository = repository or default_repository

    # ---- listing ----------------------------------------------------------

    def tree(self, user_id: str, workspace_id: str) -> WorkspaceDataTree:
        return WorkspaceDataTree(
            datasets=self.sync_datasets(user_id, workspace_id),
            saved_queries=self.repository.list_saved_queries(user_id, workspace_id),
            notebooks=self.repository.list_notebooks(user_id, workspace_id),
        )

    def sync_datasets(self, user_id: str, workspace_id: str) -> list[Dataset]:
        """Reconcile metadata with the tables that actually exist in DuckDB."""
        known = {dataset.table_name.lower(): dataset for dataset in self.repository.list_datasets(user_id, workspace_id)}
        with self.engine.session(user_id, workspace_id) as cursor:
            tables = self.engine.list_tables(cursor)
            present = {table["name"].lower() for table in tables}
            vanished = [dataset.table_name for key, dataset in known.items() if key not in present]
            self.repository.delete_datasets_by_table(user_id, workspace_id, vanished)

            synced: list[Dataset] = []
            for table in tables:
                columns = [DatasetColumn(**column) for column in table["columns"]]
                try:
                    rows = self.engine.row_count(cursor, table["name"])
                except duckdb.Error:
                    rows = 0
                dataset = known.get(table["name"].lower())
                if dataset is None:
                    now = _now()
                    dataset = Dataset(
                        id=f"ds-{uuid4().hex[:16]}",
                        user_id=user_id,
                        workspace_id=workspace_id,
                        folder_id=None,
                        name=table["name"],
                        table_name=table["name"],
                        source_type="sql",
                        source_label="Created with SQL" if table["kind"] == "table" else "SQL view",
                        source_meta={"kind": table["kind"]},
                        row_count=rows,
                        column_count=len(columns),
                        columns=columns,
                        created_at=now,
                        updated_at=now,
                    )
                    self.repository.save_dataset(dataset)
                elif dataset.row_count != rows or dataset.columns != columns or dataset.table_name != table["name"]:
                    dataset = dataset.model_copy(
                        update={
                            "table_name": table["name"],
                            "row_count": rows,
                            "column_count": len(columns),
                            "columns": columns,
                            "updated_at": _now(),
                        }
                    )
                    self.repository.save_dataset(dataset)
                synced.append(dataset)
        return sorted(synced, key=lambda item: item.created_at)

    def get_dataset(self, user_id: str, dataset_id: str) -> Dataset:
        dataset = self.repository.get_dataset(dataset_id, user_id)
        if dataset is None:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        return dataset

    # ---- importing --------------------------------------------------------

    def import_file(
        self,
        *,
        user_id: str,
        workspace_id: str,
        folder_id: str | None,
        path: Path,
        display_name: str,
        source_type: str = "file",
        source_label: str | None = None,
        source_meta: dict[str, Any] | None = None,
    ) -> list[Dataset]:
        """Create one table per file (one per sheet for a workbook) from a staged file."""
        lower = display_name.lower()
        if not lower.endswith(SUPPORTED_UPLOAD_EXTENSIONS):
            raise HTTPException(
                status_code=400,
                detail=f"'{display_name}' is not a supported file. Use CSV, TSV, JSON, Parquet or Excel (.xlsx).",
            )
        size = path.stat().st_size
        if not size:
            raise HTTPException(status_code=400, detail=f"'{display_name}' is empty.")
        created: list[Dataset] = []
        with self.engine.session(user_id, workspace_id) as cursor:
            existing = {table["name"] for table in self.engine.list_tables(cursor)}
            if lower.endswith(".xlsx"):
                sheets = _excel_to_csv(path)
                if not sheets:
                    raise HTTPException(status_code=400, detail=f"'{display_name}' has no sheets with data.")
                for sheet_name, sheet_path in sheets:
                    label = display_name if len(sheets) == 1 else f"{display_name} / {sheet_name}"
                    stem = Path(display_name).stem
                    table = safe_table_name(stem if len(sheets) == 1 else f"{stem}_{sheet_name}", existing)
                    _create_table(cursor, table, sheet_path, ".csv")
                    existing.add(table)
                    created.append(
                        self._register(cursor, user_id, workspace_id, folder_id, table, label, source_type,
                                       source_label or display_name, {**(source_meta or {}), "sheet": sheet_name}, size)
                    )
            else:
                table = safe_table_name(display_name, existing)
                _create_table(cursor, table, path, _extension(lower))
                created.append(
                    self._register(cursor, user_id, workspace_id, folder_id, table, display_name, source_type,
                                   source_label or display_name, source_meta or {}, size)
                )
        return created

    def import_remote(self, *, user_id: str, workspace_id: str, folder_id: str | None, provider: str, url: str,
                      dataset: str, config: str | None, split: str | None, name: str | None) -> list[Dataset]:
        try:
            resolved = remote.resolve(provider, url=url, dataset=dataset, config=config, split=split)
        except remote.RemoteImportError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        extension = remote.infer_extension(resolved)
        display = name.strip() if name and name.strip() else resolved.filename
        if not display.lower().endswith(SUPPORTED_UPLOAD_EXTENSIONS):
            display = f"{display}{extension}"
        with self.engine.staging_file(user_id, workspace_id, f"download{extension}") as target:
            try:
                remote.download(resolved, target)
            except remote.RemoteImportError as error:
                raise HTTPException(status_code=400, detail=str(error)) from error
            return self.import_file(
                user_id=user_id,
                workspace_id=workspace_id,
                folder_id=folder_id,
                path=target,
                display_name=display,
                source_type=provider,
                source_label=resolved.label,
                source_meta=resolved.meta,
            )

    def import_database(self, *, user_id: str, workspace_id: str, folder_id: str | None, connection_id: str,
                        password: str | None, access_token: str | None, schema_name: str | None,
                        table_name: str | None, query: str | None, limit: int, name: str | None) -> Dataset:
        from src.sources.database import DatabaseSource, friendly_error

        config = self.repository.resolve_connection_config(
            connection_id, user_id, password=password, access_token=access_token
        )
        if config is None:
            raise HTTPException(status_code=404, detail="Saved connection not found.")
        if not table_name and not (query and query.strip()):
            raise HTTPException(status_code=422, detail="Choose a table or write a query to import.")
        saved = next((item for item in self.repository.list_saved_connections(user_id) if item.id == connection_id), None)
        source = DatabaseSource(config)
        if table_name:
            select = source.select_table(table_name, schema_name, limit)
            label = f"{schema_name}.{table_name}" if schema_name else table_name
        else:
            select = query.strip().rstrip(";")
            label = "SQL query"
        display = (name or "").strip() or (table_name or "query_result")
        with self.engine.staging_file(user_id, workspace_id, "database_extract.csv") as target:
            try:
                with source.engine.connect() as connection, target.open("w", newline="", encoding="utf-8") as handle:
                    result = connection.execution_options(stream_results=True).execute(source.text(select))
                    writer = csv.writer(handle)
                    writer.writerow(list(result.keys()))
                    written = 0
                    while batch := result.fetchmany(5000):
                        for row in batch:
                            writer.writerow([_csv_cell(value) for value in row])
                        written += len(batch)
                        if not table_name and written >= limit:
                            break
            except HTTPException:
                raise
            except Exception as error:
                raise HTTPException(status_code=400, detail=f"Could not read from the database: {friendly_error(error)}") from error
            datasets = self.import_file(
                user_id=user_id,
                workspace_id=workspace_id,
                folder_id=folder_id,
                path=target,
                display_name=f"{display}.csv",
                source_type="database",
                source_label=f"{saved.name if saved else config.type} · {label}",
                source_meta={
                    "connection_id": connection_id,
                    "database_type": config.type,
                    "schema_name": schema_name,
                    "table_name": table_name,
                    "query": None if table_name else select,
                    "row_limit": limit,
                },
            )
        dataset = datasets[0]
        if dataset.name.endswith(".csv"):
            dataset = dataset.model_copy(update={"name": dataset.name[:-4]})
            self.repository.save_dataset(dataset)
        return dataset

    def samples(self) -> list[SampleDataset]:
        if not SAMPLES_DIR.is_dir():
            return []
        items = []
        for path in sorted(SAMPLES_DIR.glob("*.csv")):
            items.append(
                SampleDataset(
                    id=path.stem,
                    name=path.stem.replace("_", " ").title(),
                    description=SAMPLE_DESCRIPTIONS.get(path.stem, "Sample CSV dataset."),
                    file_name=path.name,
                    size_bytes=path.stat().st_size,
                )
            )
        for path in sorted(SAMPLES_DIR.glob("*/*.csv")):
            items.append(
                SampleDataset(
                    id=f"{path.parent.name}/{path.stem}",
                    name=f"{path.parent.name} · {path.stem.replace('_', ' ')}",
                    description="WIC agency statistics (US food programme), one indicator per file.",
                    file_name=path.name,
                    size_bytes=path.stat().st_size,
                )
            )
        return items

    def import_sample(self, *, user_id: str, workspace_id: str, folder_id: str | None, sample_id: str) -> Dataset:
        sample = next((item for item in self.samples() if item.id == sample_id), None)
        if sample is None:
            raise HTTPException(status_code=404, detail="Sample dataset not found.")
        source = SAMPLES_DIR / f"{sample_id}.csv"
        with self.engine.staging_file(user_id, workspace_id, sample.file_name) as target:
            target.write_bytes(source.read_bytes())
            return self.import_file(
                user_id=user_id,
                workspace_id=workspace_id,
                folder_id=folder_id,
                path=target,
                display_name=sample.file_name,
                source_type="sample",
                source_label=f"Sample · {sample.name}",
                source_meta={"sample_id": sample_id},
            )[0]

    def _register(self, cursor, user_id: str, workspace_id: str, folder_id: str | None, table: str, name: str,
                  source_type: str, source_label: str, source_meta: dict[str, Any], size: int) -> Dataset:
        columns = [DatasetColumn(**column) for column in self.engine.table_columns(cursor, table)]
        now = _now()
        dataset = Dataset(
            id=f"ds-{uuid4().hex[:16]}",
            user_id=user_id,
            workspace_id=workspace_id,
            folder_id=folder_id,
            name=name,
            table_name=table,
            source_type=source_type,
            source_label=source_label,
            source_meta=source_meta,
            row_count=self.engine.row_count(cursor, table),
            column_count=len(columns),
            size_bytes=size,
            columns=columns,
            created_at=now,
            updated_at=now,
        )
        return self.repository.save_dataset(dataset)

    # ---- editing ----------------------------------------------------------

    def update_dataset(self, user_id: str, dataset_id: str, *, name: str | None, folder_id: str | None,
                       move: bool) -> Dataset:
        dataset = self.get_dataset(user_id, dataset_id)
        updates: dict[str, Any] = {"updated_at": _now()}
        if move:
            updates["folder_id"] = folder_id
        if name and name.strip() and name.strip() != dataset.name:
            with self.engine.session(user_id, dataset.workspace_id) as cursor:
                tables = {table["name"]: table["kind"] for table in self.engine.list_tables(cursor)}
                kind = tables.get(dataset.table_name, "table")
                new_table = safe_table_name(name.strip(), set(tables) - {dataset.table_name})
                if new_table != dataset.table_name:
                    statement = "ALTER VIEW" if kind == "view" else "ALTER TABLE"
                    cursor.execute(f"{statement} {quote_ident(dataset.table_name)} RENAME TO {quote_ident(new_table)}")
            updates.update({"name": name.strip(), "table_name": new_table})
        return self.repository.save_dataset(dataset.model_copy(update=updates))

    def delete_dataset(self, user_id: str, dataset_id: str) -> None:
        dataset = self.get_dataset(user_id, dataset_id)
        with self.engine.session(user_id, dataset.workspace_id) as cursor:
            kinds = {table["name"]: table["kind"] for table in self.engine.list_tables(cursor)}
            kind = kinds.get(dataset.table_name)
            if kind == "view":
                cursor.execute(f"DROP VIEW IF EXISTS {quote_ident(dataset.table_name)}")
            elif kind == "table":
                cursor.execute(f"DROP TABLE IF EXISTS {quote_ident(dataset.table_name)}")
        self.repository.delete_dataset(dataset_id, user_id)

    # ---- browsing ---------------------------------------------------------

    def rows(self, user_id: str, dataset_id: str, *, offset: int, limit: int, sort: str | None,
             direction: str, search: str | None) -> DatasetRows:
        dataset = self.get_dataset(user_id, dataset_id)
        with self.engine.session(user_id, dataset.workspace_id) as cursor:
            columns = self.engine.table_columns(cursor, dataset.table_name)
            if not columns:
                raise HTTPException(status_code=404, detail="The table behind this dataset no longer exists.")
            names = {column["name"] for column in columns}
            where, params = "", []
            if search and search.strip():
                searchable = [column["name"] for column in columns][:MAX_SEARCH_COLUMNS]
                where = " WHERE " + " OR ".join(
                    f"CAST({quote_ident(name)} AS VARCHAR) ILIKE ?" for name in searchable
                )
                params = [f"%{search.strip()}%"] * len(searchable)
            order = ""
            if sort and sort in names:
                order = f" ORDER BY {quote_ident(sort)} {'DESC' if direction == 'desc' else 'ASC'} NULLS LAST"
            table = quote_ident(dataset.table_name)
            total = int(cursor.execute(f"SELECT count(*) FROM {table}{where}", params).fetchone()[0])
            rows = cursor.execute(
                f"SELECT * FROM {table}{where}{order} LIMIT ? OFFSET ?",
                [*params, limit, offset],
            ).fetchall()
        return DatasetRows(
            dataset_id=dataset_id,
            columns=[DatasetColumn(**column) for column in columns],
            rows=to_json_rows(rows),
            total_rows=total,
            offset=offset,
            limit=limit,
        )

    def column_stats(self, user_id: str, dataset_id: str) -> list[ColumnHeaderStats]:
        dataset = self.get_dataset(user_id, dataset_id)
        with self.engine.session(user_id, dataset.workspace_id) as cursor:
            columns = self.engine.table_columns(cursor, dataset.table_name)
            return header_stats(cursor, dataset.table_name, columns)

    def inspect(self, user_id: str, dataset_id: str) -> DatasetInspection:
        dataset = self.get_dataset(user_id, dataset_id)
        with self.engine.session(user_id, dataset.workspace_id) as cursor:
            columns = self.engine.table_columns(cursor, dataset.table_name)
            return inspect(cursor, dataset.id, dataset.table_name, columns, dataset.size_bytes)

    # ---- SQL --------------------------------------------------------------

    def run_query(self, user_id: str, workspace_id: str, sql: str, *, offset: int = 0, limit: int = 1000,
                  read_only: bool = False) -> QueryResult:
        """Run a script; page through the result of its last statement."""
        started = time.perf_counter()
        with self.engine.session(user_id, workspace_id) as cursor:
            try:
                statements = cursor.extract_statements(sql)
            except duckdb.Error as error:
                raise QueryError(str(error)) from error
            if not statements:
                raise QueryError("There is no SQL statement to run.")
            kinds = [_statement_type(statement) for statement in statements]
            if read_only:
                blocked = [kind for kind, statement in zip(kinds, statements, strict=True)
                           if not _is_read_only(kind, statement.query)]
                if blocked:
                    raise QueryError(
                        f"Only read-only queries are allowed here; found {', '.join(sorted(set(blocked)))}."
                    )
            try:
                for statement in statements[:-1]:
                    cursor.execute(statement.query)
                last, last_kind = statements[-1].query.strip().rstrip(";").strip(), kinds[-1]
                columns, rows, total = self._execute_last(cursor, last, last_kind, offset, limit)
            except duckdb.InterruptException as error:
                raise QueryError("The query was stopped because it ran longer than the time limit.") from error
            except duckdb.Error as error:
                raise QueryError(_clean_error(error)) from error
        elapsed = int((time.perf_counter() - started) * 1000)
        changed = any(kind in WRITE_STATEMENTS for kind in kinds)
        message = None
        if last_kind not in READ_ONLY_STATEMENTS and not rows:
            message = f"{last_kind.replace('_', ' ').title()} statement executed."
        return QueryResult(
            columns=columns,
            rows=rows,
            total_rows=total,
            offset=offset,
            limit=limit,
            elapsed_ms=elapsed,
            statement_type=last_kind,
            statements_executed=len(statements),
            message=message,
            tables_changed=changed,
        )

    def _execute_last(self, cursor, query: str, kind: str, offset: int, limit: int):
        if kind == "SELECT":
            try:
                total = int(cursor.execute(f"SELECT count(*) FROM ({query})").fetchone()[0])
                result = cursor.execute(f"SELECT * FROM ({query}) LIMIT {int(limit)} OFFSET {int(offset)}")
                return _describe(result), to_json_rows(result.fetchall()), total
            except duckdb.ParserException:
                pass
        result = cursor.execute(query)
        if result.description is None:
            return [], [], 0
        fetched = result.fetchmany(min(offset + limit, MAX_UNPAGED_ROWS))
        return _describe(result), to_json_rows(fetched[offset:offset + limit]), len(fetched)

    def save_query_as_table(self, user_id: str, workspace_id: str, folder_id: str | None, sql: str, name: str) -> Dataset:
        with self.engine.session(user_id, workspace_id) as cursor:
            statements = cursor.extract_statements(sql)
            if len(statements) != 1 or not _is_read_only(_statement_type(statements[0]), statements[0].query):
                raise HTTPException(status_code=400, detail="Save as table needs exactly one SELECT query.")
            existing = {table["name"] for table in self.engine.list_tables(cursor)}
            table = safe_table_name(name, existing)
            query = statements[0].query.strip().rstrip(";")
            try:
                cursor.execute(f"CREATE TABLE {quote_ident(table)} AS {query}")
            except duckdb.Error as error:
                raise HTTPException(status_code=400, detail=_clean_error(error)) from error
            return self._register(cursor, user_id, workspace_id, folder_id, table, name.strip(), "query",
                                  "Saved query result", {"sql": query}, 0)

    # ---- exporting --------------------------------------------------------

    def export_table(self, user_id: str, dataset_id: str, fmt: str, target: Path, limit: int | None = None) -> Dataset:
        dataset = self.get_dataset(user_id, dataset_id)
        select = f"SELECT * FROM {quote_ident(dataset.table_name)}"
        if limit:
            select += f" LIMIT {int(limit)}"
        self.export_select(user_id, dataset.workspace_id, select, fmt, target)
        return dataset

    def export_select(self, user_id: str, workspace_id: str, select: str, fmt: str, target: Path) -> None:
        with self.engine.session(user_id, workspace_id) as cursor:
            try:
                if fmt == "xlsx":
                    _write_xlsx(cursor.execute(select), target)
                    return
                options = {
                    "csv": "FORMAT csv, HEADER true",
                    "json": "FORMAT json, ARRAY true",
                    "parquet": "FORMAT parquet",
                }[fmt]
                cursor.execute(f"COPY ({select}) TO {sql_literal(target.as_posix())} ({options})")
            except duckdb.Error as error:
                raise HTTPException(status_code=400, detail=_clean_error(error)) from error

    def staged_export(self, user_id: str, workspace_id: str, filename: str):
        return self.engine.staging_file(user_id, workspace_id, filename)


class QueryError(ValueError):
    """A query DuckDB rejected; the message is shown to the analyst as is."""


def _is_read_only(kind: str, query: str) -> bool:
    if kind in READ_ONLY_STATEMENTS:
        return True
    head = query.lstrip().split(None, 1)[0].upper() if query.strip() else ""
    return kind == "MULTI" and head in {"PIVOT", "UNPIVOT"}


def _describe(result) -> list[DatasetColumn]:
    return [
        DatasetColumn(name=item[0], type=str(item[1]), kind=column_kind(str(item[1])))
        for item in (result.description or [])
    ]


ABSOLUTE_PATH = re.compile(r"(?:[A-Za-z]:[\\/]|/)(?:[^\"'\s\\/]+[\\/])+([^\"'\s\\/]+)")


def _clean_error(error: Exception) -> str:
    """DuckDB's message without its SQL excerpt, and without server paths: a
    staged file is named by its file name only."""
    text = str(error).strip()
    text = text.split("\n\nLINE")[0] if "\n\nLINE" in text else text
    return ABSOLUTE_PATH.sub(lambda match: match.group(1), text)


def _extension(lower_name: str) -> str:
    for suffix in (*CSV_EXTENSIONS, *JSON_EXTENSIONS, ".parquet"):
        if lower_name.endswith(suffix):
            return suffix
    return ".csv"


def _create_table(cursor, table: str, path: Path, extension: str) -> None:
    source = sql_literal(path.as_posix())
    target = quote_ident(table)
    if extension in JSON_EXTENSIONS:
        attempts = [f"read_json_auto({source})", f"read_json_auto({source}, format='newline_delimited')"]
    elif extension == ".parquet":
        attempts = [f"read_parquet({source})"]
    else:
        attempts = [
            f"read_csv({source}, auto_detect=true)",
            f"read_csv({source}, auto_detect=true, sample_size=-1)",
            f"read_csv({source}, auto_detect=true, all_varchar=true)",
            # Files saved by older spreadsheet tools are often Latin-1, not UTF-8.
            f"read_csv({source}, auto_detect=true, encoding='latin-1')",
        ]
    # The first reader's complaint is the one that describes the file; the
    # fallbacks' errors only say why a looser reading failed too.
    first_error: Exception | None = None
    for reader in attempts:
        try:
            cursor.execute(f"CREATE TABLE {target} AS SELECT * FROM {reader}")
            return
        except duckdb.Error as error:
            first_error = first_error or error
            cursor.execute(f"DROP TABLE IF EXISTS {target}")
    # DuckDB follows the reason with pages of sniffer settings; two lines say it.
    reason = " ".join(_clean_error(first_error).splitlines()[:2])
    raise HTTPException(status_code=400, detail=f"Could not read {path.name}: {reason}")


def _excel_to_csv(path: Path) -> list[tuple[str, Path]]:
    """Write each non-empty sheet as CSV beside the workbook; DuckDB reads those."""
    from openpyxl import load_workbook

    try:
        workbook = load_workbook(path, read_only=True, data_only=True)
    except Exception as error:
        raise HTTPException(status_code=400, detail=f"Could not open the workbook: {error}") from error
    sheets = []
    try:
        for index, sheet in enumerate(workbook.worksheets):
            target = path.parent / f"sheet_{index}.csv"
            wrote_rows = 0
            with target.open("w", newline="", encoding="utf-8") as handle:
                writer = csv.writer(handle)
                for row in sheet.iter_rows(values_only=True):
                    if row is None or all(cell is None for cell in row):
                        continue
                    writer.writerow([_csv_cell(cell) for cell in row])
                    wrote_rows += 1
            if wrote_rows:
                sheets.append((sheet.title, target))
    finally:
        workbook.close()
    return sheets


def _csv_cell(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value).hex()
    return value


def _write_xlsx(result, target: Path) -> None:
    from openpyxl import Workbook

    workbook = Workbook(write_only=True)
    sheet = workbook.create_sheet("data")
    sheet.append([item[0] for item in result.description or []])
    written = 0
    while batch := result.fetchmany(5000):
        for row in batch:
            sheet.append([_xlsx_cell(value) for value in row])
        written += len(batch)
        if written >= 1_000_000:
            break
    workbook.save(target)


def _xlsx_cell(value: Any) -> Any:
    if value is None or isinstance(value, (int, float, str, bool, datetime, date)):
        if isinstance(value, datetime) and value.tzinfo is not None:
            return value.replace(tzinfo=None)
        return value
    return str(value)


dataset_service = DataworkService()
