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

The "old" columns are the run before the repair round gained the tables' structure and
relationships (it sent only the SQL and the error); the "new" columns are the current app.

| | 1.5B, old | 1.5B, new | 7B, old | 7B, new |
|---|---|---|---|---|
| Execution accuracy, lenient | 53/100 | 55/100 | 68/100 | 71/100 |
| Execution accuracy, strict | 53/100 | 54/100 | 64/100 | 65/100 |
| First query failed | 31 | 31 | 8 | 8 |
| Repaired query ran | 6 | 8 | 1 | 4 |
| Correct thanks to the repair round | 2 | 4 | 0 | 3 |
| Answered without any query | 0 | 0 | 9 | 9 |
| Median time per answer | 2.5 s | 2.1 s | 12.4 s | 12.3 s |

With the old repair round, almost every query that still failed (22 of 25 with 1.5B, 6 of 7
with 7B) took a column from the wrong table. The new round turns 3 of 7B's failures into right
answers and loses none; 1.5B gains 4 but loses the 2 that the old round fixed (a string
written in double quotes, `"English"`), and all 23 queries it still gets wrong take a column
from a table that does not have it. Over 100 questions a difference of two or three is within
the noise. Many wrong results guess a value the model cannot see, since only the schema
reaches it: Aruba's code is `ABW`, not `AW`; the data writes `JetBlue Airways`, not
`Jetblue Airways`. `car_1`, whose tables share column names such as `Model` and `Make`, is
the hardest database (7B: 2 of 10).

For reference, on the whole dev set and with prompts that differ from this app's, published
execution accuracy is 67.0% for Codex with three rows per table in the prompt and 64.9%
(zero-shot) and 67.4% (few-shot) for GPT-4; see "Comparing with published numbers" below.

The first run also found an engine bug: a `CHECKPOINT` scheduled after the history write
could land between the steps of the next assistant query and hang the engine (fixed in
`frontend/src/engine/duckdb.js`, with a regression test).

## Tuning and test sets

The 100 questions above were read while the repair round was designed, so they no longer measure
it fairly. `eval/PROTOCOL.md` sets out what replaced them: a 300-question tuning sample on which
changes are tried, and test sets run once per frozen configuration (the other 500 eligible Spider
questions).

```
python eval/spider/prepare.py path/to/spider_data.zip 300 2026 sample-300.json   # holds the 100 of sample.json
python eval/spider/prepare.py path/to/spider_data.zip 800 2026 sample-all.json
node eval/spider/heldout.mjs sample-all.json sample-300.json sample-heldout.json
node eval/spider/run.mjs --sample sample-300.json --joins off --model qwen2.5-coder:1.5b --ollama http://127.0.0.1:11434
node eval/compare.mjs eval/results/<before>.json eval/results/<after>.json --labels A,B
```

`--joins off|list|inline` sets how the relationships reach the first prompt (off is the app's
setting: the repair round only). On the tuning set neither `list` nor `inline` raised execution
accuracy, with Qwen2.5-Coder 1.5B or DeepSeek, and `list` lowered it on single-table questions;
the numbers and the decision are in `eval/PROTOCOL.md` and `eval/results/compare-spider300-*.md`.
The Parquet files reach the page from a local server (`eval/serve.mjs`) rather than through
Playwright, which cannot pass files above about 75 MB.

## Relationships between tables

When a query fails, the repair round now shows the model the tables' structure and the relationships
between them, which `frontend/src/engine/relations.js` finds in the data (tables imported from files
carry no foreign keys). `relations.mjs` scores them against the foreign keys Spider declares in
`tables.json`, counting a relationship as found when Spider declares a key between the same two
columns, in either direction:

```
python eval/spider/prepare_relations.py path/to/spider_data.zip   # after prepare.py
node eval/spider/relations.mjs --split dev
node eval/spider/relations.mjs --split train
```

| | Databases | Declared keys | Found | Precision | Recall | Median / max time |
|---|---|---|---|---|---|---|
| dev (rules tuned here) | 20 | 63 | 54 | 53/54 (98.1%) | 53/63 (84.1%) | 119 / 651 ms |
| train (unseen) | 146 | 730 | 652 | 555/652 (85.1%) | 555/730 (76.0%) | 101 / 1,608 ms |

The train figures are the honest estimate: the rules were tuned while looking at the dev databases
only. Reading 30 of the 97 train relationships that Spider does not declare, chosen at random, 20
are real join paths it leaves out (`trip.end_station_id` to `station.id`, `takes.course_id` to
`course.course_id`) and 10 are coincidences, mostly a count such as `order_quantity` whose values
fall among the ids of a table its name mentions. Most missed keys have names that give no hint
(`matches.winner_id` to `players.player_id`) or values that do not all appear in the key.

## Comparing with published numbers

The published figures below are on the whole dev set, with prompts that differ from this
app's (some show rows of data to the model), so they are a reference point, not a ranking:

- Codex (davinci), zero-shot, prompt with three rows per table: 67.0% EX
  (Rajkumar et al., 2022, Table 1).
- GPT-4 zero-shot 64.9%, few-shot 67.4% EX (Pourreza and Rafiei, DIN-SQL, Table 1).
