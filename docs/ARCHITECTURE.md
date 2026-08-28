# Data Profiling Agent — Architecture

## The shape of the product

Work is organised by **workspace**. Inside one, an analyst configures a profiling
run, executes it, reviews what came back, resolves the decisions a machine is not
allowed to make alone, and files the report.

The governing decision is that **upload and database are two answers to one
question**, not two products. They diverge only at the Source step; from there
both carry the same `ProfilingRunConfig` through the same screens into the same
`ProfileResult`. That is why there is one column picker, one rule builder, one
masking panel and one report — adding a capability adds it to both source types
at once.

```text
Source ──► Columns ──► Checks ──► Review ──► Run ──► Results ──► HITL ──► Save
  │                       │
  │                       ├── metrics and report sections
  │                       ├── data quality and validation rules
  │                       ├── hypothesis tests (type-gated columns)
  │                       └── PII classification and masking
  │
  ├── upload files or a whole folder (CSV, Excel)
  └── connect to a database (test, save, reuse; browse schema → table → columns)
```

The Agent sits across the flow rather than beside it: the same configuration
object the pickers edit is what it reads and writes, so a request in words and a
click produce the same result.

## Execution

```mermaid
flowchart LR
    UI["Profiling flow (React)"]
    API["FastAPI"]
    PLAN["Planner"]
    RULES["Rule engine"]
    PII["PII policy"]
    DUCK["DuckDB executor"]
    DB["Database executor"]
    WF["Agent workflow"]
    STORE[("Reports, runs, traces, HITL")]

    UI --> API
    API --> PLAN
    PLAN --> DUCK
    PLAN --> DB
    DUCK --> WF
    DB --> WF
    RULES --> WF
    PII --> WF
    WF --> STORE
    STORE --> UI
```

**Files** are profiled by DuckDB. **Database targets** are profiled by query
pushdown: metrics and validation rules both become SQL that runs on the source, so
a table is never copied across the wire. A SQL-query target is the one exception —
it has no table to push down to, so its result set is staged and handed to DuckDB.

`ProfilingPlanner` turns a schema plus the run config into a per-column metric
plan. Executors compute it, and evaluate the rule set in the same session, keyed by
rule identity so the engine and the executor agree on one result per rule.

## The agent workflow

`ProfilingAgentWorkflow.complete_profile` is where a raw profile becomes the
product's artefact. It is deterministic end to end; the LLM explains results later,
in chat, and never invents one.

1. Evaluate the configured rules; failures join the findings.
2. Attach hypothesis test results.
3. Classify PII and apply the masking policy.
4. Recommend cleaning — **after** masking, so no recommendation can quote a raw value.
5. Raise HITL checkpoints, including one per sensitive column.
6. Generate insights, metrics and the trace, then persist the report.

## The PII rule

Detection answers *what a column is*. Masking answers *how its values are shown*.
They are separate so a reviewer can accept a classification and still choose a
different behaviour, or reject it outright.

**Source data is never rewritten.** Masking is applied to what is shown — report
previews, exports, traces, HITL evidence and agent answers — so the source of
truth stays intact while nothing downstream leaks a raw value. A reviewer can
clear a column (`is_pii: false`), mark one the detector missed, and pick from
`none | partial | full | redact | hash | tokenize` per column. `hash` and
`tokenize` are deterministic, so masked values still join.

The report agent is told which columns are masked and is instructed never to
reconstruct one.

## Statistical test eligibility

A correlation over a category code, or an ANOVA grouped by a customer id, returns
a number that means nothing. Rather than let a test fail at run time, every test
advertises, per role, the columns that satisfy it, and the UI offers only those.
The rules combine type, absolute cardinality, a unique-per-row guard, and — for
numerics — a cardinality-to-rows ratio, so a monetary measure is never offered as
a grouping variable.

## Storage

SQLite by default, PostgreSQL in production, behind one repository split into
mixins. It holds workspaces and folders, profile reports, agent runs and traces,
HITL records, conversations, knowledge documents, user rules, and saved database
connections.

A saved connection stores its password only when `CONNECTION_SECRET_KEY` is
configured and the analyst opts in; the value is encrypted before it is written and
never returned to the browser. Without the key the platform refuses to store it and
asks on each use — failing closed is the right default for a credential.

## Where things live

| Area | Module |
| --- | --- |
| Run configuration contract | `src/models/schemas.py` |
| Metric planning | `src/profiling/planner.py` |
| Execution | `src/profiling/executors/{duckdb,database}` |
| Data quality rules | `src/profiling/quality_rules.py` |
| PII detection and masking | `src/agents/pii.py`, `src/profiling/pii_policy.py` |
| Cleaning advice | `src/profiling/cleaning.py` |
| Test eligibility | `src/analysis/test_eligibility.py` |
| Orchestration | `src/agents/workflow.py` |
| Natural-language configuration | `src/agents/config_agent.py` |
| Report Q&A | `src/agents/report_chat_agent.py` |
| Profiling flow UI | `frontend/src/profiling/` |
| Report sections | `frontend/src/results/` |
