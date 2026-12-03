"""The data assistant: questions in words, answered with SQL that actually ran.

The model never sees the rows wholesale and never reports a number it made up.
It is given the schema of the tables in context (names, types, a few example
values), writes DuckDB SQL, and the app runs that SQL read-only. A failing query
is sent back once with its error for a correction. When results come back, a
second short call turns them into a plain-language answer.

Without a configured model the assistant still works for the common questions
(overview, missing values, duplicates, top values, averages, counts) through a
small built-in planner, so the panel is useful on a fresh install.
"""

from __future__ import annotations

import csv
import io
import re
import unicodedata
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

from src.config import get_settings
from src.datawork.engine import quote_ident, sql_literal
from src.datawork.service import DataworkService, QueryError
from src.models.datawork import (
    AssistantLLMOptions,
    AssistantQuery,
    AssistantRequest,
    AssistantResponse,
    AssistantStatus,
    Dataset,
)

MAX_CONTEXT_TABLES = 8
MAX_CONTEXT_COLUMNS = 60
MAX_QUERIES = 3
PREVIEW_ROWS = 200
RESULT_ROWS_FOR_SUMMARY = 20
SQL_BLOCK = re.compile(r"```(?:sql|duckdb)\s*\n(.*?)```", re.DOTALL | re.IGNORECASE)

SYSTEM_PROMPT = """You are the data assistant of VDAgent, a data workbench. You answer questions \
about the user's tables by writing DuckDB SQL; the application runs every query you write and shows \
its result directly under it.

Rules:
- Use only the tables and columns listed under "Tables". Wrap identifiers in double quotes \
exactly as listed.
- Write read-only SQL only (SELECT, WITH, SUMMARIZE, DESCRIBE). Never create, change or delete data.
- Put each query in its own ```sql fenced block, at most {max_queries} queries. Put the query that \
answers the question first.
- Before each query write one short numbered heading saying what it shows, e.g. "1. Revenue by region".
- Prefer aggregates to raw rows. Add LIMIT 100 to any query that could return many rows.
- If the question cannot be answered from these tables, say so and suggest what could be asked instead.
- For a chart or a statistical model the user asks for, you may add one ```python block for the \
notebook: inside it `df = await sql("SELECT ...")` returns a pandas DataFrame, and pandas, numpy and \
matplotlib are available.
- Reply in the language the user writes in. Keep the prose short; the results speak for themselves.

Tables:
{tables}
"""

SUMMARY_PROMPT = """These are the results of the queries you wrote (first rows of each, as CSV).

{results}

Answer the user's question "{question}" in 2-5 short sentences or bullets, quoting the key numbers. \
Do not write SQL. Reply in the language of the question. If a query failed, say what is missing."""

FIX_PROMPT = """This DuckDB query failed:

```sql
{sql}
```

Error: {error}

Return only the corrected query in one ```sql block, using the tables and columns listed earlier."""


@dataclass
class ModelChoice:
    provider: str
    model: str
    api_key: str
    base_url: str | None


class AssistantUnavailableError(Exception):
    pass


class DataAssistant:
    def __init__(self, service: DataworkService) -> None:
        self.service = service

    # ---- status -----------------------------------------------------------

    def status(self) -> AssistantStatus:
        settings = get_settings()
        allow_custom = settings.data_allow_custom_llm_endpoints
        providers = [
            {
                "id": "openai",
                "label": "OpenAI",
                "configured": bool(settings.openai_api_key),
                "default_model": settings.model_name,
                "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
                "requires_key": True,
                "allowed": True,
            },
            {
                "id": "deepseek",
                "label": "DeepSeek",
                "configured": bool(settings.deepseek_api_key),
                "default_model": settings.deepseek_model,
                "models": ["deepseek-chat", "deepseek-reasoner"],
                "requires_key": True,
                "allowed": True,
            },
            {
                "id": "ollama",
                "label": "Ollama (local)",
                "configured": allow_custom,
                "default_model": "qwen2.5-coder:7b",
                "models": ["qwen2.5-coder:7b", "llama3.1:8b", "mistral:7b"],
                "requires_key": False,
                "allowed": allow_custom,
            },
            {
                "id": "custom",
                "label": "OpenAI-compatible",
                "configured": False,
                "default_model": "",
                "models": [],
                "requires_key": True,
                "allowed": allow_custom,
            },
        ]
        default = next(item for item in providers if item["id"] == settings.llm_provider)
        return AssistantStatus(
            configured=default["configured"],
            provider=default["id"],
            model=default["default_model"],
            providers=providers,
        )

    def choose_model(self, options: AssistantLLMOptions) -> ModelChoice | None:
        """The model to call, or None when nothing usable is configured."""
        settings = get_settings()
        provider = settings.llm_provider if options.provider == "default" else options.provider
        if provider == "openai":
            key = options.api_key or settings.openai_api_key
            choice = ModelChoice("openai", options.model or settings.model_name, key, settings.openai_base_url or None)
        elif provider == "deepseek":
            key = options.api_key or settings.deepseek_api_key
            choice = ModelChoice("deepseek", options.model or settings.deepseek_model, key, settings.deepseek_base_url)
        elif provider == "ollama":
            if not settings.data_allow_custom_llm_endpoints:
                raise AssistantUnavailableError("Local models are turned off on this server (DATA_ALLOW_CUSTOM_LLM_ENDPOINTS).")
            choice = ModelChoice("ollama", options.model or "qwen2.5-coder:7b", "ollama", settings.ollama_base_url)
        else:
            if not settings.data_allow_custom_llm_endpoints:
                raise AssistantUnavailableError("Custom model endpoints are turned off on this server (DATA_ALLOW_CUSTOM_LLM_ENDPOINTS).")
            parsed = urlparse(options.base_url or "")
            if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                raise AssistantUnavailableError("Enter the base URL of the OpenAI-compatible API, e.g. https://host/v1.")
            if not options.model:
                raise AssistantUnavailableError("Enter the model name to use with the custom endpoint.")
            choice = ModelChoice("custom", options.model, options.api_key or "none", options.base_url)
        if not choice.api_key:
            return None
        return choice

    # ---- answering --------------------------------------------------------

    async def answer(self, request: AssistantRequest) -> AssistantResponse:
        datasets = self._context_datasets(request)
        choice = self.choose_model(request.llm)
        if choice is None:
            return self._builtin_answer(request, datasets)
        return await self._llm_answer(request, datasets, choice)

    def _context_datasets(self, request: AssistantRequest) -> list[Dataset]:
        available = self.service.sync_datasets(request.user_id, request.workspace_id)
        by_id = {dataset.id: dataset for dataset in available}
        ordered: list[Dataset] = []
        for dataset_id in [request.active_dataset_id, *request.dataset_ids]:
            if dataset_id and dataset_id in by_id and by_id[dataset_id] not in ordered:
                ordered.append(by_id[dataset_id])
        if not ordered:
            ordered = available
        return ordered[:MAX_CONTEXT_TABLES]

    async def _llm_answer(self, request: AssistantRequest, datasets: list[Dataset], choice: ModelChoice) -> AssistantResponse:
        from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
        from langchain_openai import ChatOpenAI

        if not datasets:
            return AssistantResponse(
                reply="There are no tables in this workspace yet. Import a file or a sample dataset, then ask again.",
                mode="llm",
                provider=choice.provider,
                model=choice.model,
            )
        llm = ChatOpenAI(
            model=choice.model,
            api_key=choice.api_key,
            base_url=choice.base_url,
            temperature=0,
            timeout=90,
            max_retries=1,
        )
        system = SYSTEM_PROMPT.format(max_queries=MAX_QUERIES, tables=self.describe_tables(request, datasets))
        messages: list[Any] = [SystemMessage(content=system)]
        for turn in request.history[-10:]:
            content = turn.content[:4000]
            messages.append(HumanMessage(content=content) if turn.role == "user" else AIMessage(content=content))
        messages.append(HumanMessage(content=request.message))

        try:
            reply = (await llm.ainvoke(messages)).content
        except Exception as error:
            raise AssistantUnavailableError(f"The model call failed: {_short_error(error)}") from error
        reply = reply if isinstance(reply, str) else str(reply)

        queries: list[AssistantQuery] = []
        for index, sql in enumerate(SQL_BLOCK.findall(reply)[:MAX_QUERIES]):
            query = self._run(request, sql.strip(), primary=index == 0)
            if query.error and not query.blocked:
                fixed = await self._fix(llm, messages, reply, query, request)
                if fixed is not None:
                    reply = reply.replace(sql, fixed.sql + "\n", 1)
                    query = fixed.model_copy(update={"primary": index == 0})
            queries.append(query)

        summary = None
        if request.explain_results and queries:
            summary = await self._summarize(llm, request.message, queries)
        return AssistantResponse(
            reply=reply.strip(),
            summary=summary,
            queries=queries,
            mode="llm",
            provider=choice.provider,
            model=choice.model,
        )

    async def _fix(self, llm, messages: list[Any], reply: str, failed: AssistantQuery,
                   request: AssistantRequest) -> AssistantQuery | None:
        from langchain_core.messages import AIMessage, HumanMessage

        prompt = FIX_PROMPT.format(sql=failed.sql, error=failed.error)
        try:
            response = await llm.ainvoke([*messages, AIMessage(content=reply), HumanMessage(content=prompt)])
        except Exception:
            return None
        blocks = SQL_BLOCK.findall(str(response.content))
        if not blocks:
            return None
        retried = self._run_with(request.user_id, request.workspace_id, failed, blocks[0].strip())
        return retried if not retried.error else None

    async def _summarize(self, llm, question: str, queries: list[AssistantQuery]) -> str | None:
        from langchain_core.messages import HumanMessage

        sections = []
        for index, query in enumerate(queries, start=1):
            if query.error:
                sections.append(f"Query {index} failed: {query.error}")
                continue
            sections.append(f"Query {index} ({query.result.total_rows} rows):\n{_result_csv(query)}")
        prompt = SUMMARY_PROMPT.format(results="\n\n".join(sections), question=question[:500])
        try:
            response = await llm.ainvoke([HumanMessage(content=prompt)])
        except Exception:
            return None
        text = str(response.content).strip()
        return SQL_BLOCK.sub("", text).strip() or None

    def _run(self, request: AssistantRequest, sql: str, *, primary: bool, title: str | None = None) -> AssistantQuery:
        query = AssistantQuery(sql=sql, title=title, primary=primary)
        return self._run_with(request.user_id, request.workspace_id, query, sql)

    def _run_with(self, user_id: str, workspace_id: str, query: AssistantQuery, sql: str) -> AssistantQuery:
        try:
            result = self.service.run_query(user_id, workspace_id, sql, limit=PREVIEW_ROWS, read_only=True)
        except QueryError as error:
            message = str(error)
            updated = query.model_copy(
                update={"sql": sql, "error": message, "result": None, "blocked": message.startswith("Only read-only")}
            )
        else:
            updated = query.model_copy(update={"sql": sql, "result": result, "error": None})
        self.service.repository.add_query_history(
            user_id=user_id,
            workspace_id=workspace_id,
            sql=sql,
            status="error" if updated.error else "success",
            error=updated.error,
            row_count=updated.result.total_rows if updated.result else 0,
            elapsed_ms=updated.result.elapsed_ms if updated.result else 0,
            source="assistant",
        )
        return updated

    # ---- schema context ---------------------------------------------------

    def describe_tables(self, request: AssistantRequest, datasets: list[Dataset]) -> str:
        blocks = []
        with self.service.engine.session(request.user_id, request.workspace_id) as cursor:
            for dataset in datasets:
                lines = [f'Table {quote_ident(dataset.table_name)} ({dataset.row_count:,} rows) — "{dataset.name}"']
                for column in dataset.columns[:MAX_CONTEXT_COLUMNS]:
                    lines.append(f"  - {quote_ident(column.name)} {column.type}{_column_hint(cursor, dataset, column)}")
                if len(dataset.columns) > MAX_CONTEXT_COLUMNS:
                    lines.append(f"  … {len(dataset.columns) - MAX_CONTEXT_COLUMNS} more columns")
                blocks.append("\n".join(lines))
        return "\n\n".join(blocks)

    # ---- built-in planner ---------------------------------------------------

    def _builtin_answer(self, request: AssistantRequest, datasets: list[Dataset]) -> AssistantResponse:
        notice = (
            "No language model is configured, so this answer comes from the built-in analyses. "
            "Add an API key in Settings → AI to ask free-form questions."
        )
        if not datasets:
            return AssistantResponse(
                reply="There are no tables in this workspace yet. Import a file or a sample dataset first.",
                mode="builtin",
                provider="builtin",
                model="rules",
                notice=notice,
            )
        failure = explain_failed_sql(request.message)
        if failure:
            return AssistantResponse(reply=failure, mode="builtin", provider="builtin", model="rules", notice=notice)
        dataset = datasets[0]
        plan = plan_builtin(request.message, dataset)
        queries = [
            self._run(request, step.sql, primary=index == 0, title=step.title) for index, step in enumerate(plan)
        ]
        lines = [f"Built-in analysis of **{dataset.name}** (`{dataset.table_name}`):", ""]
        for index, query in enumerate(queries, start=1):
            lines.append(f"{index}. {query.title}")
            lines.append("")
            lines.append(f"```sql\n{query.sql}\n```")
            lines.append("")
        summaries = []
        for step, query in zip(plan, queries, strict=True):
            if query.error:
                summaries.append(f"{query.title} failed: {query.error}")
            elif query.result and step.summarize:
                try:
                    text = step.summarize(query.result, dataset)
                except (IndexError, KeyError, TypeError, ValueError):
                    text = None
                if text:
                    summaries.append(text)
        return AssistantResponse(
            reply="\n".join(lines).strip(),
            summary="\n\n".join(summaries) or None,
            queries=queries,
            mode="builtin",
            provider="builtin",
            model="rules",
            notice=notice,
        )


@dataclass
class BuiltinStep:
    title: str
    sql: str
    summarize: Any = None


QUALITY_WORDS = ("quality", "chat luong", "inconsistent", "nhat quan", "clean", "loi du lieu")
MISSING_WORDS = ("null", "missing", "thieu", "empty", "khuyet", "rong")
DUPLICATE_WORDS = ("duplicate", "trung lap", "trung", "dup")
TOP_WORDS = ("top", "common", "pho bien", "nhieu nhat", "frequent", "distribution", "phan bo")
STAT_WORDS = ("average", "mean", "trung binh", "avg", "sum", "tong", "max", "min", "median")
STATS_WORDS = ("statistic", "stats", "thong ke")
COUNT_WORDS = ("how many", "count", "bao nhieu", "so dong", "rows")
ID_COLUMN = re.compile(r"(^|_)(id|key|code)$|^id_", re.IGNORECASE)
PATTERN_WORDS = ("pattern", "correlat", "tuong quan", "xu huong", "trend", "relationship", "lien quan")


# \bError: so a Python "ZeroDivisionError:" from a notebook cell is not taken for SQL.
FAILED_SQL = re.compile(r"```(?:sql)?\s*\n(?P<sql>.*?)```.*?\bError:\s*(?P<error>.+)", re.DOTALL | re.IGNORECASE)
CANDIDATES = re.compile(r"Candidate (?:bindings|tables|functions):\s*(?P<names>[^\n]+)", re.IGNORECASE)
MISSING_NAME = re.compile(r'Referenced (column|table) "?(?P<name>[^"\s]+)"? not found', re.IGNORECASE)


def explain_failed_sql(message: str) -> str | None:
    """Explain a pasted failing query from DuckDB's own message. DuckDB already
    names the missing column or table and the closest ones that exist, which
    answers most "why did this fail" questions without a model."""
    match = FAILED_SQL.search(message)
    if not match:
        return None
    error = match.group("error").strip().split("\n")[0]
    lines = ["**Why it failed**", "", f"DuckDB reported: `{error[:400]}`", ""]
    missing = MISSING_NAME.search(error)
    candidates = CANDIDATES.search(match.group("error"))
    if missing:
        lines.append(f"There is no {missing.group(1)} called `{missing.group('name')}` where the query looks for it.")
    if candidates:
        names = candidates.group("names").strip()
        lines.append(f"The closest names that do exist: {names}. Replace the name and run it again.")
    elif not missing:
        lines.append("Check the part of the query the message points at; open it in the SQL editor to edit and rerun.")
    return "\n".join(lines)


def plan_builtin(message: str, dataset: Dataset) -> list[BuiltinStep]:
    """Map a question to one or two canned analyses of `dataset`, each with its own one-line answer."""
    text = _fold(message)
    table = quote_ident(dataset.table_name)
    column = _mentioned_column(text, dataset)
    # Identifiers are numbers but not measurements; correlating them is noise.
    numeric = [col.name for col in dataset.columns if col.kind == "numeric" and not ID_COLUMN.search(col.name)]
    steps: list[BuiltinStep] = []

    wants_quality = _mentions(text, QUALITY_WORDS)
    if wants_quality or _mentions(text, MISSING_WORDS):
        steps.append(BuiltinStep(
            "Missing values per column",
            "SELECT column_name, column_type,\n"
            "       CAST(round(null_percentage * count / 100) AS BIGINT) AS missing,\n"
            "       null_percentage AS missing_pct\n"
            f"FROM (SUMMARIZE {table})\nORDER BY missing_pct DESC;",
            _summarize_missing,
        ))
    if wants_quality or _mentions(text, DUPLICATE_WORDS):
        steps.append(BuiltinStep(
            "Duplicate rows",
            "SELECT count(*) AS total_rows,\n"
            f"       count(*) - (SELECT count(*) FROM (SELECT DISTINCT * FROM {table})) AS duplicate_rows\n"
            f"FROM {table};",
            _summarize_duplicates,
        ))
    if steps:
        return steps

    if column and _mentions(text, TOP_WORDS):
        ident = quote_ident(column)
        return [BuiltinStep(
            f"Most common values of {column}",
            f"SELECT {ident}, count(*) AS n,\n"
            "       round(100.0 * count(*) / sum(count(*)) OVER (), 2) AS pct\n"
            f"FROM {table}\nGROUP BY ALL\nORDER BY n DESC\nLIMIT 20;",
            _summarize_top,
        )]
    if column and _mentions(text, STAT_WORDS):
        ident = quote_ident(column)
        return [BuiltinStep(
            f"Statistics of {column}",
            f"SELECT count({ident}) AS n, min({ident}) AS min, max({ident}) AS max,\n"
            f"       round(avg({ident}), 4) AS mean, median({ident}) AS median, round(sum({ident}), 4) AS total\n"
            f"FROM {table};",
            _summarize_stats(column),
        )]
    if _mentions(text, STATS_WORDS) and numeric:
        return [BuiltinStep(
            "Statistics of the numeric columns",
            "SELECT column_name, min, max,\n"
            "       round(TRY_CAST(avg AS DOUBLE), 3) AS mean, q50 AS median,\n"
            "       round(TRY_CAST(std AS DOUBLE), 3) AS std, null_percentage AS missing_pct\n"
            f"FROM (SUMMARIZE {table})\nWHERE TRY_CAST(avg AS DOUBLE) IS NOT NULL;",
            _summarize_numeric,
        )]
    if _mentions(text, PATTERN_WORDS) and len(numeric) >= 2:
        pairs = [(a, b) for i, a in enumerate(numeric[:6]) for b in numeric[i + 1:6]]
        sql = "\nUNION ALL\n".join(
            f"SELECT {sql_literal(a)} AS column_a, {sql_literal(b)} AS column_b, "
            f"round(corr({quote_ident(a)}, {quote_ident(b)}), 3) AS correlation FROM {table}"
            for a, b in pairs
        ) + "\nORDER BY abs(correlation) DESC NULLS LAST;"
        return [BuiltinStep("Correlation between numeric columns", sql, _summarize_correlation)]
    if _mentions(text, COUNT_WORDS) and not _mentions(text, ("overview", "tong quan")):
        return [BuiltinStep(
            "Row count",
            f"SELECT count(*) AS rows FROM {table};",
            lambda result, _dataset: f"The table has {_cell(result, 0, 'rows'):,} rows.",
        )]
    return [
        BuiltinStep("Column overview", f"SUMMARIZE {table};", _summarize_overview),
        BuiltinStep("Sample rows", f"SELECT *\nFROM {table}\nLIMIT 10;"),
    ]


def _mentions(folded_text: str, words) -> bool:
    """Whether a keyword starts a word of the text. Matching from a word start
    keeps short Vietnamese keys out of English words ("rong" in "wrong") while
    still letting stems match ("correlat" in "correlation")."""
    return any(re.search(rf"\b{re.escape(word)}", folded_text) for word in words)


def _index(result, name: str) -> int:
    return [column.name for column in result.columns].index(name)


def _cell(result, row: int, name: str):
    return result.rows[row][_index(result, name)]


def _summarize_missing(result, dataset: Dataset) -> str:
    gaps = [(row[_index(result, "column_name")], float(row[_index(result, "missing_pct")] or 0)) for row in result.rows]
    gaps = [(name, pct) for name, pct in gaps if pct > 0]
    if not gaps:
        return f"No column of {dataset.table_name} has missing values."
    listed = ", ".join(f"{name} ({pct:g}%)" for name, pct in gaps[:5])
    return f"{len(gaps)} of {len(result.rows)} columns have missing values: {listed}."


def _summarize_duplicates(result, dataset: Dataset) -> str:
    total, duplicates = int(_cell(result, 0, "total_rows")), int(_cell(result, 0, "duplicate_rows"))
    if not duplicates:
        return f"No duplicate rows among {total:,} rows."
    return f"{duplicates:,} of {total:,} rows ({100 * duplicates / total:.1f}%) repeat another row exactly."


def _summarize_top(result, dataset: Dataset) -> str:
    if not result.rows:
        return "The column has no values."
    value, count, pct = result.rows[0][0], result.rows[0][1], result.rows[0][2]
    return f"The most common value is {value!r}: {count:,} rows ({pct}%)."


def _summarize_stats(column: str):
    def summarize(result, dataset: Dataset) -> str:
        row = dict(zip([item.name for item in result.columns], result.rows[0], strict=True))
        return (
            f"{column}: {row['n']:,} values from {row['min']} to {row['max']}, "
            f"mean {row['mean']}, median {row['median']}, total {row['total']}."
        )

    return summarize


def _summarize_numeric(result, dataset: Dataset) -> str:
    names = [row[_index(result, "column_name")] for row in result.rows]
    more = "…" if len(names) > 8 else ""
    return f"{len(names)} numeric columns summarised: {', '.join(names[:8])}{more}."


def _summarize_correlation(result, dataset: Dataset) -> str:
    rows = [row for row in result.rows if row[2] is not None]
    if not rows:
        return "No correlation could be computed."
    a, b, r = rows[0]
    strength = "strong" if abs(r) >= 0.7 else "moderate" if abs(r) >= 0.4 else "weak"
    return f"The strongest relationship is between {a} and {b} (r = {r}), which is {strength}."


def _summarize_overview(result, dataset: Dataset) -> str:
    kinds: dict[str, int] = {}
    for column in dataset.columns:
        kinds[column.kind] = kinds.get(column.kind, 0) + 1
    shape = ", ".join(f"{count} {kind}" for kind, count in sorted(kinds.items(), key=lambda item: -item[1]))
    gaps = [row for row in result.rows if float(row[_index(result, "null_percentage")] or 0) > 0]
    missing = f"{len(gaps)} columns have missing values." if gaps else "No column has missing values."
    return f"{dataset.table_name} has {dataset.row_count:,} rows and {len(dataset.columns)} columns ({shape}). {missing}"


def _mentioned_column(folded_text: str, dataset: Dataset) -> str | None:
    best = None
    for column in dataset.columns:
        name = _fold(column.name)
        variants = {name, name.replace("_", " ")}
        if any(variant and variant in folded_text for variant in variants):
            if best is None or len(column.name) > len(best):
                best = column.name
    return best


def _fold(value: str) -> str:
    text = unicodedata.normalize("NFKD", value.replace("đ", "d").replace("Đ", "D"))
    return "".join(char for char in text if not unicodedata.combining(char)).lower()


def _column_hint(cursor, dataset: Dataset, column) -> str:
    """A short hint of what a column holds, so the model writes valid filters."""
    table, ident = quote_ident(dataset.table_name), quote_ident(column.name)
    try:
        if column.kind == "text":
            distinct = cursor.execute(f"SELECT approx_count_distinct({ident}) FROM {table}").fetchone()[0] or 0
            values = cursor.execute(
                f"SELECT {ident} FROM {table} WHERE {ident} IS NOT NULL GROUP BY ALL ORDER BY count(*) DESC LIMIT 8"
            ).fetchall()
            shown = ", ".join(sql_literal(str(row[0])[:40]) for row in values[: 8 if distinct <= 30 else 3])
            return f" — {distinct} distinct, e.g. {shown}" if shown else ""
        if column.kind in {"numeric", "date"}:
            low, high = cursor.execute(f"SELECT min({ident}), max({ident}) FROM {table}").fetchone()
            return f" — range {low} … {high}" if low is not None else ""
    except Exception:
        return ""
    return ""


def _result_csv(query: AssistantQuery) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([column.name for column in query.result.columns])
    for row in query.result.rows[:RESULT_ROWS_FOR_SUMMARY]:
        writer.writerow(row)
    return buffer.getvalue()


def _short_error(error: Exception) -> str:
    text = str(error)
    if "401" in text or "invalid_api_key" in text.lower() or "authentication" in text.lower():
        return "the API key was rejected (401). Check it in Settings → AI."
    if "429" in text:
        return "the provider is rate limiting requests (429). Try again shortly."
    return text[:300]
