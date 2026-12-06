# Assistant evaluation on Spider

The questions in `eval/assistant` were written for this project. To check the assistant
against questions nobody here wrote, this folder runs it on a sample of the dev set of
**Spider** (Yu et al., 2018, CC BY-SA 4.0), the most used text-to-SQL benchmark.

## Data

`prepare.py` reads the Spider release re-hosted at
`huggingface.co/datasets/HAL-9001/spider-databases` (`spider_data.zip`, checked against
its published SHA-256) and writes `eval/spider/.data/` (not committed):

- every table of every dev database, exported from SQLite to Parquet through DuckDB;
- `sample.json`: 100 questions drawn with seed 2026 from the eligible ones.

A question is eligible when its gold SQL runs on the original SQLite database and on the
Parquet copies in DuckDB with the same result, and that result has 1 to 200 rows (the
assistant shows at most 200). Spider writes many string constants in double quotes, which
DuckDB reads as names, so those are turned into single-quoted strings first. Two strings in
`wta_1` are not valid UTF-8, which the browser's DuckDB refuses to read; they are replaced
(U+FFFD) in the working copy, the way the gold queries read them. Of the 1,034 dev
questions, 800 are eligible; 147 gold queries do not run in DuckDB (mostly SQLite's loose
`GROUP BY`), 64 return no rows or more than 200, and 23 give a different result in the two
engines.

```
python eval/spider/prepare.py path/to/spider_data.zip 100 2026
node eval/spider/run.mjs --model qwen2.5-coder:7b --ollama http://127.0.0.1:11434
```

## How it runs

For each database the runner opens VDAgent in a fresh browser profile, imports that
database's tables, runs the gold queries in the browser's DuckDB, and asks each question
with the same `askAssistant()` the Assistant panel uses, with every table of the database
in context. Only the schema reaches the model, as in the app. A question is correct when
the first query the assistant runs returns the gold result, compared as in
`eval/assistant` (`eval/match.mjs`): column names and order ignored, numbers to two
decimals, row order only where the gold query has `ORDER BY`. "Strict" also needs the same
number of columns, which is closest to Spider's own execution accuracy.

Results go to `eval/results/spider-<model>.json`. Those files quote Spider's questions, gold
SQL and a few result rows, so they are under Spider's licence, CC BY-SA 4.0, not the
project's MIT licence.

## Results (temperature 0, Ollama on CPU)

| | Qwen2.5-Coder 1.5B | Qwen2.5-Coder 7B |
|---|---|---|
| Execution accuracy, lenient | 53/100 | 68/100 |
| Execution accuracy, strict | 53/100 | 64/100 |
| Query still failing after the repair round | 25 | 7 |
| Correct thanks to the repair round | 2 | 0 |
| Answered without any query | 0 | 9 |
| Median time per answer | 2.5 s | 12.4 s |

Almost every failing query (22 of 25 with 1.5B, 6 of 7 with 7B) takes a column from the
wrong table. Many wrong results guess a value the model cannot see, since only the schema
reaches it: Aruba's code is `ABW`, not `AW`; the data writes `JetBlue Airways`, not
`Jetblue Airways`. `car_1`, whose tables share column names such as `Model` and `Make`, is
the hardest database (7B: 1 of 10).

For reference, on the whole dev set and with prompts that differ from this app's, published
execution accuracy is 67.0% for Codex with three rows per table in the prompt and 64.9%
(zero-shot) and 67.4% (few-shot) for GPT-4; see "Comparing with published numbers" below.

The first run also found an engine bug: a `CHECKPOINT` scheduled after the history write
could land between the steps of the next assistant query and hang the engine (fixed in
`frontend/src/engine/duckdb.js`, with a regression test).

## Comparing with published numbers

The published figures below are on the whole dev set, with prompts that differ from this
app's (some show rows of data to the model), so they are a reference point, not a ranking:

- Codex (davinci), zero-shot, prompt with three rows per table: 67.0% EX
  (Rajkumar et al., 2022, Table 1).
- GPT-4 zero-shot 64.9%, few-shot 67.4% EX (Pourreza and Rafiei, DIN-SQL, Table 1).
