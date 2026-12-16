# Evaluation protocol

This file is written before the test runs it describes, and changed only by adding to the log at
the end. It exists because the earlier evaluation could not tell a real improvement from tuning to
the test:

- The 46 questions in `eval/assistant` were written by the author, and the prompt was revised after
  reading the failures on those same questions (7B went from 64% to 97% on them). They stay as a
  functional check (declining out-of-scope messages, stating assumptions, Vietnamese questions),
  not as evidence of accuracy. They are all single-table, so the changes below leave their prompts
  unchanged.
- The 100 Spider questions of `eval/spider/.data/sample.json` were read while the repair round was
  designed, and the relationship rules (`frontend/src/engine/relations.js`) were tuned on the same
  20 Spider dev databases. With 100 questions the 95% interval is about ±9 points.

## Sets

| Set | Questions | Role | Read while designing? |
|---|---|---|---|
| Spider dev, `sample-300.json` (seed 2026, holds the 100 above) | 300 | Tuning: every prompt or rule change is tried here first | Yes |
| Spider dev, `sample-heldout.json` (`eval/spider/heldout.mjs`) | the other 500 eligible | Test: run once per frozen configuration | No |
| BIRD dev, `eval/bird/.data/sample.json` (`eval/bird/prepare.py`, seed 2026) | 500 eligible | Test on 11 databases no rule or prompt was tuned on; dirty data, values that must be guessed, evidence given as a hint | No |
| Spider train databases (146) and BIRD dev databases (11) | – | Test for relationship finding (`eval/spider/relations.mjs --split train`, `--split bird`) | No |

Eligibility is the same for every set: the gold query gives the same result on the original SQLite
database and in DuckDB, with 1 to 200 rows (`eval/spider/prepare.py`, `eval/bird/prepare.py`).

Spider (2018) is old enough to be in the training data of the models evaluated; BIRD (2023) less
so. Contamination raises both configurations of a comparison alike, so it weakens the absolute
numbers more than the differences between configurations.

## Item 1.1: relationships in the first prompt

Configurations, all with the repair round unchanged (structure, relationships, value-free error):

- **A** (`--joins off`): the relationships reach only the repair round, as before.
- **B** (`--joins list`): join conditions listed under the tables, with a rule to use them.
- **B2** (`--joins inline`): each referencing column marked `→ "table"."key"`, with a rule to join
  only when the question needs a column of the other table.

The final configuration is chosen on the tuning set only, then frozen and run once on each test set.

Hypotheses, for each model and each test set:

1. **H1 (primary).** The final configuration raises strict execution accuracy over all questions.
2. **H2.** It raises strict execution accuracy on questions whose gold query joins tables.
3. **H3.** It does not lower strict execution accuracy on single-table questions; reported with the
   95% interval of the paired difference, since a non-significant drop is not proof of none.

Analysis:

- Primary measure: strict execution accuracy (same rows and same number of columns). Lenient
  (extra columns allowed) is secondary.
- Paired comparison of A and the final configuration on the same questions: exact McNemar test,
  two-sided, α = 0.05, with Holm's correction across the H1 tests (models × test sets). Accuracy with
  95% Wilson intervals; the paired difference with an Agresti–Min interval (`eval/compare.mjs`).
- Secondary: the subsets above (and BIRD's difficulty levels), first-query errors by kind, prompt
  length, time per answer. Times are compared only between runs that did not share the CPU.
- Every run is reported, including those that show no gain or a loss. No question is removed after
  a run.
- Models: Qwen2.5-Coder 1.5B and 7B through Ollama on the CPU, temperature 0; a hosted model when
  a key is available.

## Pipeline changes: local repair (C1) and self-consistency (C2)

Written on 2026-12-14, while the first runs below were under way and before any of their results
was read. Both are switches of `askAssistant` (`frontend/src/assistant/agent.js`), off in the app
until a decision below turns them on; neither sends the model anything it did not see before.

- **C1, local repair** (`--local-repair on`). Before the repair round, two mistakes are fixed from
  DuckDB's error and the table structure alone, without the model: a column taken from the wrong
  table of a join (`Table "T2" does not have a column named "X"`), moved to the one other table of
  the query that has it; and a string written in double quotes, as SQLite allows, compared with
  something and naming no table or column, rewritten in single quotes. Up to three such fixes,
  each run at once; a query still failing goes to the repair round as before, as far as it was
  fixed. Aimed at the largest class of 1.5B's errors (see the 1.1 decision above). DeepSeek wrote
  no failing first query on the tuning set, so C1 cannot change its results and is run with 1.5B.
- **C2, self-consistency** (`--samples 5`). Five answers to the same messages, the first at
  temperature 0 and four at 0.7 (seeds 1 to 4 where the provider takes one); the first query of
  each runs, and the answer whose result most others share is kept, a tie going to the earlier
  answer (so to the one at temperature 0). A query that fails has no vote. Costs four more model
  calls a question.

- **C3, dynamic few-shot** (`--examples 3`). Three worked examples, a question and its SQL, from
  Spider's training set (7,680 that run in DuckDB, 146 databases none of which is evaluated on;
  `eval/spider/examples.py`), chosen for each question by the form of the question: table and
  column words, numbers and values masked, then TF-IDF cosine over words and pairs of words, with
  the words that name an operation (how many, average, each, more than…) weighed at least as a
  word in 2% of the questions (`frontend/src/assistant/examples.js`). No example below a
  similarity of 0.2, so a question unlike all of them (in Vietnamese, say) gets none. Done in the
  browser: nothing about the question leaves it.
- **C4, only the columns asked for** (`--columns exact`), added after the C2 runs showed DeepSeek's
  strict accuracy far below its lenient one: one rule in the prompt, that the first query selects
  exactly what the question asks for, with context in a second query.

Procedure, as asked: each change is tried first on the 100 questions of `sample.json`, against A
on the same questions; it goes on to the 300 of the tuning set only if it is **better on the 100:
more questions gained than lost, by strict execution accuracy**. With 100 questions this is a
screening step, not a test; the 300 decide which changes are kept, with the same analysis as
item 1.1, and only the kept configuration is run on the test sets. The 100 and the 300 have both
been read before, so neither result is evidence by itself.

## Log

- **2026-12-13.** Tuning set, Qwen2.5-Coder 1.5B, A vs B (`results/compare-spider300-1.5b-joins.md`):
  strict 60.0% vs 59.3% overall (p = 0.88); questions with a join 32.2% vs 41.1% (p = 0.10);
  single-table 71.9% vs 67.1% (p = 0.06). Of the 17 single-table questions B lost, in 14 the model
  joined a table the question did not need. A on the 100 earlier questions matched the earlier
  run's outcome on 99 of them. B2 was written in response and is being run on the tuning set.
- **2026-12-13.** BIRD dev prepared (`eval/bird/prepare.py`): 1,308 of 1,534 questions eligible
  (left out: 2 fail in SQLite, 92 return no rows or over 200, 97 fail in DuckDB after the four
  mechanical changes, 35 give another result in DuckDB). Sample of 500: 307 simple, 150 moderate,
  43 challenging, over all 11 databases. SQLite's own `sqlite_sequence` table is not exported. In
  Spider, `world_1` has that table among its Parquet files and it has been in the prompt for that
  database in every Spider run so far, alike for every configuration; it is kept so that Spider
  runs stay comparable.
- **2026-12-13.** The PC went to sleep from 18:56 to 21:50 and every run in progress stopped; those
  runs were started again from the beginning, none was pieced together. The evaluations now serve
  the Parquet files from a local HTTP server (`eval/serve.mjs`) instead of through Playwright,
  which could not pass BIRD's 100 MB `postHistory` table; the files are the same.
- **2026-12-13.** Tuning set, all runs complete (strict execution accuracy, change against A,
  exact McNemar p):

  | Model | A | B (list) | B2 (inline) |
  |---|---|---|---|
  | Qwen2.5-Coder 1.5B | 60.0% | 59.3% (−0.7, p = 0.88) | 58.0% (−2.0, p = 0.38) |
  | DeepSeek (`deepseek-chat`, V4.1-Flash without reasoning) | 50.3% | 48.3% (−2.0, p = 0.29) | 50.3% (±0, p = 1.00) |

  Lenient: 1.5B 60.3 / 60.0 / 58.3%; DeepSeek 79.0 / 79.7 / 80.3%. DeepSeek's strict score is far
  below its lenient one because it adds columns the question did not ask for. A first B run of
  DeepSeek lost one database to a DuckDB-WASM import error ("function signature mismatch"); the
  runner now retries an import once in a fresh browser profile, and B was run again in full.
  Qwen2.5-Coder 7B was stopped by the sleep at 38 questions and is left for the test sets: at
  about 25 s a question on this CPU, three tuning runs take over six hours.

  **Decision.** Neither way of putting the relationships in the first prompt raises accuracy on
  the tuning set, for the small or the large model; the list lowers single-table accuracy (the
  1.5B model joins tables it does not need). Following this protocol the final configuration is
  A: the app keeps the relationships for the repair round only (`JOINS_IN_PROMPT = false` in
  `frontend/src/assistant/agent.js`). Item 1.1 is recorded as a negative result and is not run on
  the test sets as a confirmatory test.

  **What the errors show instead.** Of 1.5B's 56 first queries under A that take a column from a
  table that does not have it, 40 already join the right tables and 39 fail as `Table "T2" does
  not have a column named "X"`: the model knows the join but puts the column on the wrong alias.
  Join conditions in the prompt do not address that; checking which table owns each column
  (schema linking, item 1.3) would.
- **2026-12-13.** Relationship finding on BIRD's 11 dev databases, a test set for the current rules
  (`results/bird-relations-dev.json`, run on an otherwise idle machine): precision 71/162 (43.8%),
  recall 71/102 (69.6%) against BIRD's declared keys; median 262 ms, at most 3.0 s. One database
  explains most of the gap: in `european_football_2`, 83 of the 94 relationships found are wrong,
  coordinate columns such as `Match.home_player_X3` (values 1 to 11, inside the range of
  `Player.id`, and named after the player table), while the real references
  (`home_player_1` → `Player.player_api_id`) come after the 60th column of `Match` and are never
  checked. On the other 10 databases precision is 60/68 (88.2%) and recall 60/73 (82.2%), close to
  Spider's unseen train databases (85.1%, 76.0%). Some relationships counted wrong are real joins
  BIRD does not declare (`transactions_1k.CustomerID` to `customers.CustomerID`). These BIRD
  results have now been read: a rule change prompted by them would be tuned on this set, so it
  would need another unseen set to be tested.
- **2026-12-13.** A first run of the BIRD relationship scoring lost `codebase_community` when the
  page was reloaded mid-run ("execution context was destroyed … navigation"): the Vite dev server
  reloads the page when a source file of the app changes, and `agent.js` was edited during the
  run. Run alone, the database imports in about 12 s and its relationships take 3 s. **Rule from
  now on: no file under `frontend/src` changes while an evaluation runs.**
- **2026-12-14.** From now on an evaluation runs against a frozen copy of the app (`src`, `public`,
  `index.html` copied to a separate folder and served by its own Vite server, `--base`), so the
  app's sources can change while it runs without reloading its pages. The rule above still holds
  for the copy.
- **2026-12-14.** C1 on the 100, Qwen2.5-Coder 1.5B: strict 53 → 57 (4 gained, 0 lost, p = 0.13).
  Of the 4, 3 are the string rule (`!= "USA"`, `!= "English"` twice), each right once quoted; one
  (dev-0947) had no local fix and differs by run-to-run variation. The column rule fixed 5
  queries so that they ran, none of them right, and none right under A either. In one of them it
  turned `ON T1.tourney_id = T2.tourney_id` into `T1.tourney_id = T1.tourney_id`, a cross join:
  the rule now leaves a query alone when the move would compare a column with itself. Passes the
  screen; the 300 run uses the rule with that guard.
- **2026-12-14.** C2 on the 100, DeepSeek, against A run again the same day (the earlier A gave the
  same strict outcome on 95 of the 100, so differences of a few questions are noise): strict 39 →
  38 (1 gained, 2 lost), lenient 75 → 73; median time 1.8 s → 7.1 s. In 63 of the 100 the five
  answers gave one result. Does not pass the screen for DeepSeek.
- **2026-12-14.** C3 on the 100. Qwen2.5-Coder 1.5B against A: strict 53 → 59 (11 gained, 5 lost,
  p = 0.21); the prompt grows from about 870 to 1,040 tokens. DeepSeek against A run again: strict
  39 → 56 (17 gained, 0 lost, p < 0.001), lenient 75 → 78; 99 of the 100 questions got three
  examples (median similarity 0.55). Passes the screen for both models; run on the 300. Times in
  these runs are not compared: the 1.5B and DeepSeek runs shared the CPU.
- **2026-12-14.** C4 on the 100, DeepSeek against A run again: strict 39 → 72 (36 gained, 3 lost,
  p < 0.001), lenient 75 → 74. The model's answers are as often right as before; what changes is
  that the first query no longer adds columns. Passes the screen; run on the 300, and C3 with C4
  on the 100.
- **2026-12-14.** DeepSeek on the 300, A run again the same day as the baseline (it gave the earlier
  A's strict outcome on 292 of 300, 153 against 151 right). C3: strict 51.0% → 64.0% (45 gained,
  6 lost, p < 0.001; paired change +12.9 points, 95% CI +8.5 to +17.4); questions with a join
  42.2% → 54.4% (p = 0.019); lenient 80.0% → 84.0% (p = 0.023), so the examples also make more
  answers right, not only shaped like the gold. Median time 1.1 s → 1.2 s
  (`results/compare-spider300-deepseek-examples.md`).
- **2026-12-14.** C2 on the 100, Qwen2.5-Coder 1.5B against A: strict 53 → 60 (9 gained, 2 lost,
  p = 0.065); first queries that still fail 24 → 12, since an answer whose query runs outvotes
  one whose query fails; in 73 of the 100 the answers that ran agreed, in 17 a sampled answer was
  kept. Median time 2.9 s → 14.3 s (five answers, and a CPU shared with another run). Passes the
  screen for 1.5B (not for DeepSeek, above); run on the 300.
- **2026-12-14.** DeepSeek, C4 on the 300 against A run again: strict 51.0% → 78.3% (86 gained, 4
  lost, p < 0.001; +27.2 points, 95% CI +21.8 to +32.5); with a join 42.2% → 63.3% (p < 0.001);
  single table 54.8% → 84.8% (0 lost); lenient 80.0% → 81.3% (p = 0.54)
  (`results/compare-spider300-deepseek-exact.md`). C3 with C4 on the 100: strict 80%, against 72%
  for C4 alone (8 gained, 0 lost, p = 0.008) and 39% for A; run on the 300.
- **2026-12-14.** DeepSeek, C3 with C4 on the 300 against A run again: strict 51.0% → 83.0% (100
  gained, 4 lost, p < 0.001; +31.8 points, 95% CI +26.2 to +37.4); with a join 42.2% → 67.8%;
  single table 54.8% → 89.5%; lenient 80.0% → 83.7% (p = 0.08); median time 1.1 s both. Against C4
  alone: +4.6 points (21 gained, 7 lost, p = 0.013) (`results/compare-spider300-deepseek-exact-examples.md`).
- **2026-12-14.** The 46 functional questions (`eval/assistant`, now with the same switches),
  DeepSeek, A against C3 with C4, same day: out-of-scope messages declined 6/6 and 6/6; ambiguous
  questions with an assumption or a question back 3/4 and 3/4; in-scope questions declined 0 and
  0; replies with numbers of their own 0/36 and 0/36; lenient 32/36 and 33/36, strict 16/36 and
  32/36; Vietnamese questions 17/18 and 17/18. The behaviours this set checks are kept.
- **2026-12-14.** C1 on the 300, Qwen2.5-Coder 1.5B (with the self-comparison guard): strict 60.0% →
  61.7% (5 gained, 0 lost, p = 0.063; +1.7 points, 95% CI +0.1 to +3.2)
  (`results/compare-spider300-1.5b-local.md`). The string rule fixed 4 queries, all 4 then right;
  the column rule moved a column in 8, of which 4 then ran and 1 was right, none right before.
  The 288 questions with no local fix have the same outcome as under A, so the gain is the
  rules', not run-to-run variation. First queries failing at the end 63 → 55.
- **2026-12-14.** C4 on the 100, Qwen2.5-Coder 1.5B against A: strict 53 → 55 (4 gained, 2 lost,
  p = 0.69). It passes the screen as written (more gained than lost) but only just: this model
  rarely adds columns (strict 53, lenient 54 under A), so the rule has little to change. Run on
  the 300 as the procedure says. Next: C1, C3 and C4 together, on the 100 for 1.5B and on the 300
  for DeepSeek (for which C1 changes nothing, so this checks that the three together are no worse
  than C3 with C4).
- **2026-12-14.** DeepSeek, C1 with C3 and C4 on the 300: strict 84.7% (254), against 51.0% for A
  run again (103 gained, 2 lost, p < 0.001) (`results/compare-spider300-deepseek-all.md`). C1 made
  no fix in this run (no first query failed), so its 5 questions more than C3 with C4 (249, 5
  gained, 0 lost) are run-to-run variation of the hosted model: the same configuration in effect,
  five questions in 300 apart. Differences of that size between DeepSeek runs are not read as
  effects.
- **2026-12-14.** C3 on the 300, Qwen2.5-Coder 1.5B against A: strict 60.0% → 62.0% (28 gained, 22
  lost, p = 0.48; 95% CI of the change −2.6 to +6.6) (`results/compare-spider300-1.5b-examples.md`).
  On the 100 of the screen it had gained 11 and lost 5; on the other 200 it gained and lost 17
  each, so the screen's gain was mostly chance. First queries failing at the end 63 → 67 (a
  column not where the query looks 56 → 62); median time 2.6 s → 5.5 s with the longer prompt.
  The examples help the hosted model (+12.9 points on the same 300) and not this one.
- **2026-12-14.** C2 on the 300, Qwen2.5-Coder 1.5B against A: strict 60.0% → 64.3% (17 gained, 4
  lost, p = 0.007; +4.3 points, 95% CI +1.3 to +7.3); lenient 60.3% → 65.3% (19 gained, 4 lost,
  p = 0.003) (`results/compare-spider300-1.5b-sc5.md`). Unlike C3, the gain holds outside the
  screen: 9 gained and 2 lost on the 100, 8 and 2 on the other 200. Most of it is on one-table
  questions (+4.7 points, p = 0.013; joins +3.3, p = 0.45). A sampled answer won the vote in 46
  questions, 20 of them then right. First queries failing at the end 63 → 32; median time per
  answer 2.6 s → 11.9 s, the price of five answers and their queries.
- **2026-12-14.** C4 on the 300, Qwen2.5-Coder 1.5B against A: strict 60.0% → 60.0% (10 gained, 10
  lost, p = 1.0); lenient 60.3% → 60.7% (`results/compare-spider300-1.5b-exact.md`). No effect on
  this model, as the 100 suggested: it rarely adds columns the question did not ask for, so the
  rule has little to change. It stays in the prompt for every model because it costs nothing here
  and is the largest single gain for the hosted one.
- **2026-12-14.** C1 with C3 and C4 on the 100, Qwen2.5-Coder 1.5B: strict 53 → 60 against A (12
  gained, 5 lost, p = 0.14) and 57 → 60 against C1 alone (8 gained, 5 lost, p = 0.58). With C3 and
  C4 each at no effect on the 300, this is read as no better than C1 alone. Next, the
  configuration that adds C2, the only change with a clear gain for this model: C1, C2, C3 and C4
  together on the 100, then on the 300 if it gains more than it loses against A.
- **2026-12-14.** C1, C2, C3 and C4 together on the 100, Qwen2.5-Coder 1.5B: strict 53 → 62 against
  A (14 gained, 5 lost, p = 0.064) and 60 → 62 against C2 alone (8 gained, 6 lost, p = 0.79).
  It passes the screen against A; running on the 300. Median time per answer 16.9 s (C2 alone
  14.3 s, A 2.9 s).
- **2026-12-14.** C1, C2, C3 and C4 together on the 300, Qwen2.5-Coder 1.5B against A: strict 60.0%
  → 67.3% (36 gained, 14 lost, p = 0.003; +7.3 points, 95% CI +2.7 to +11.8); lenient 60.3% →
  68.3% (37 gained, 13 lost, p < 0.001) (`results/compare-spider300-1.5b-all-sc5.md`). Questions
  whose gold query joins tables 32.2% → 45.6% (14 gained, 2 lost, p = 0.004); one-table questions
  71.9% → 76.7% (p = 0.12). Against C2 alone: +3.0 points (29 gained, 20 lost, p = 0.25), all of it
  on joins (+9.8 points, 14 gained, 5 lost, p = 0.064; lenient p = 0.049), none on one table (15
  and 15). So the examples and the column rule, which did nothing for this model alone, help it
  with joins once several answers are voted on, though not significantly against C2 alone. First
  queries failing at the end 63 → 33; median time per answer 2.6 s → 15.7 s (C2 alone 11.9 s).
- **2026-12-14, before any test run. Frozen configuration**, chosen on the tuning set only and
  agreed with the author:
  - **F, every model:** relationships in the repair round only (as A, item 1.1 having shown no
    gain), C1 local repair, C3 three worked examples, C4 only the columns asked for
    (`--joins off --local-repair on --examples 3 --columns exact`). Tuning set, DeepSeek: strict
    51.0% → 84.7%.
  - **F for a model run on the user's machine (Ollama, WebLLM):** the same plus C2, five answers
    (`--samples 5`). Not for hosted models, where it did not pass the screen and costs five times
    the tokens. Tuning set, Qwen2.5-Coder 1.5B: strict 60.0% → 67.3%.
  - C3 picks its examples from the whole message, so on BIRD from the question and its hint
    together, as the app would from whatever the user typed.
  - Code and data run, by SHA-256 (first 16 hex digits): `agent.js` 6a2d25738eaa6da3,
    `examples.js` c10f123303af347b, `llm.js` 547a3bbfe656bf19, `public/examples/spider-train.json`
    e821c96fe426d71a, `eval/spider/run.mjs` 61bc7b730b6ca485, `sample-heldout.json`
    d169f147295c2b9a, BIRD `sample.json` 6ca8773a25e66e86. The runs use a frozen copy of
    `frontend` with these files.
  - **Test runs, each once:** A and F on the Spider held-out 500 and on the BIRD 500, with
    DeepSeek (`deepseek-chat`) and with Qwen2.5-Coder 1.5B; four H1 tests, Holm-corrected. 7B is
    not run: F with five answers would take over 30 hours on this CPU. DeepSeek first, then 1.5B,
    one run at a time, so the times of the 1.5B runs are not shared with another run.
- **2026-12-14, test runs.** DeepSeek A on the Spider held-out 500 ran from 11:25 to 11:34. The
  first F run on the same set stopped after 9 of its 500 questions: the laptop, on battery, went
  into Modern Standby at 11:30 and cut the network at 11:34:31, so the 10th question's request
  hung until the PC woke at 13:38 and the run ended on a timeout (Windows System log, Kernel-Power
  events 506, 172, 507). A had finished 20 seconds before the network went, with no request over
  5 s and no network failure among its 500 rows, so it stands. F was run again from the start
  with nothing changed; the 9 answers of the stopped run are not used. The keep-awake script now
  keeps the display on as well, which is what stops a Modern Standby laptop from entering standby.
  The F rerun shares the CPU with DeepSeek's BIRD A run, so neither run's times are compared.
- **2026-12-14. Test result 1 of 4: DeepSeek, Spider held-out 500, A against F**
  (`results/compare-test-spider500-deepseek.md`). Strict 48.6% → 80.2% (169 gained, 11 lost,
  p < 0.001; +31.5 points, 95% CI +27.0 to +35.9). H2, gold query joins tables: 45.0% → 67.3%
  (49 gained, 11 lost, p < 0.001). H3, one table: 50.5% → 86.9% (120 gained, 0 lost). Lenient
  77.6% → 83.0% (48 gained, 21 lost, p = 0.002); on joins lenient +2.3 points (p = 0.64). As on the
  tuning set, most of the strict gain is the columns rule (C4) and a smaller lenient gain remains.
  First queries failing: 6 in A and 2 in F; C1 fixed none of them, the repair round all, so no
  query failed at the end (corrected on 2026-12-14: an earlier version of this entry said no first
  query failed, reading the count of queries failing at the end). No query at all: 4 in A, 5 in F.
  Holm's correction is applied when the four H1 tests are in.
- **2026-12-14. Test result 2 of 4: DeepSeek, BIRD 500, A against F**
  (`results/compare-test-bird500-deepseek.md`). Strict 28.6% → 55.2% (135 gained, 2 lost,
  p < 0.001; +26.5 points, 95% CI +22.5 to +30.5). H2, gold query joins tables: 26.2% → 50.8% (91
  gained, 2 lost). H3, one table: 34.8% → 66.7% (44 gained, 0 lost). By BIRD's difficulty: simple
  32.9% → 62.5%, moderate 24.7% → 47.3%, challenging 11.6% → 30.2%. Lenient 54.8% → 59.4% (43
  gained, 20 lost, p = 0.005); challenging lenient 39.5% → 34.9% (2 gained, 4 lost, p = 0.69).
  First queries failing: 8 in A, 9 in F; C1 fixed none, and at the end 1 query still failed in A,
  none in F. Every F question got three examples (Spider's training set, no BIRD database).
  The two runs shared the CPU with the Spider F rerun and with the frontend tests, so their times
  are not compared.
- **2026-12-14.** While the 1.5B Spider A test run was under way (from 14:27), the CPU was also
  used by a measurement of the query tips (`eval/tips/measure.mjs`) and by a few browser tests,
  until about 14:45. Accuracy does not depend on it (temperature 0); that run's times are read
  with this in mind. In the thesis the four techniques are named in the order of the pipeline:
  K1 = C4 (only the columns asked for), K2 = C3 (examples), K3 = C2 (several answers), K4 = C1
  (local repair).
- **2026-12-14.** At the user's request the app's defaults in `frontend/src/assistant/agent.js` are
  now F (C1, C3 and C4 for every model, C2 for a model on the user's machine). This changes the
  file after its hash above was recorded. The 1.5B test runs still in progress use the frozen
  copy of the app taken at the freeze (served on port 5178), whose files match those hashes, and
  both runners pass every switch on the command line, so no result depends on the defaults.
- **2026-12-14.** The full browser test suite (14:54 to 15:05) and the Python tests (about 15:06 to
  15:10) ran on the same CPU as the end of the 1.5B Spider A test run and the start of the 1.5B
  Spider F run. Accuracy does not depend on it; the median time per answer of these two runs is
  read with this in mind. The test suites' own times from this window are not reported.
- **2026-12-14.** From about 15:57 to 16:22 the thesis was compiled about ten times with LuaLaTeX in
  a Docker container limited to 2 CPUs, on the same machine as the 1.5B Spider F test run. Accuracy
  does not depend on it; that run's times are read with this in mind.
- **2026-12-14.** A production build of the frontend (16:32 to 16:34) ran on the same CPU as the 1.5B
  Spider F test run, after unused files and functions were removed from the repository (the run
  uses the frozen copy of the app, which is unchanged). Accuracy does not depend on it.
- **2026-12-14, about 16:55. BIRD is dropped from the thesis at the author's request;** from now
  on only Spider is run. The decision was taken after both DeepSeek BIRD test runs (test result 2
  above), which showed a gain in strict and lenient accuracy, so it does not remove an unfavourable
  result. The two 1.5B BIRD test runs were not run: `eval/bird` (its preparation script and data)
  was deleted while the 1.5B Spider F run was under way, so the two runs queued after it stop at
  start-up. `results/test-bird500-deepseek-chat-{A,F}.json`, `results/compare-test-bird500-deepseek.md`
  and `results/bird-relations-dev.json` were deleted with it; the entries above stay as the record
  of what was planned and run. H1 is now tested twice (DeepSeek and 1.5B on the Spider held-out
  500), and Holm's correction is applied across these two tests instead of four. The thesis was
  edited to match and compiled once more (17:11 to 17:13, Docker limited to 2 CPUs) during the
  1.5B Spider F run; accuracy does not depend on it.
- **2026-12-14. Test result 2 of 2: Qwen2.5-Coder 1.5B, Spider held-out 500, A against F**
  (`results/compare-test-spider500-1.5b.md`; F from 14:51 to 18:36). Strict 59.0% → 66.4% (59
  gained, 22 lost, exact McNemar p = 4.8 × 10⁻⁵; +7.4 points, 95% CI +3.9 to +10.8). H2, gold
  query joins tables: 36.8% → 42.7% (21 gained, 11 lost, p = 0.11), **not confirmed**, unlike the
  tuning set (32.2% → 45.6%). H3, one table: 70.5% → 78.7% (38 gained, 11 lost, p = 1.4 × 10⁻⁴).
  Lenient 61.2% → 67.6% (55 gained, 23 lost, p = 3.8 × 10⁻⁴). First queries failing: 79 in A, 42
  in F, most of them a column looked for in the wrong table (70 and 39). Median time per answer
  1.7 s → 23.1 s; the F run shared the CPU with the work logged above, so its time is an upper
  bound. **Holm across the two H1 tests:** DeepSeek p = 3.3 × 10⁻³⁷, 1.5B p = 4.8 × 10⁻⁵; both
  below 0.05, so H1 holds for both models.
- **2026-12-14, 18:40.** With the chain of test runs over, the BIRD option was removed from
  `eval/spider/run.mjs` (the `--bench` switch, the BIRD data folder, BIRD's hint and difficulty
  fields, and the benchmark name in the summary; on Spider, whose samples carry none of these
  fields, the runner does the same as before). Its SHA-256 is now 80500ad331aab8ac instead of
  61bc7b730b6ca485. The evaluation-only server on port 8011 was stopped.
- **2026-12-14, about 19:20. Added before running: Qwen2.5-Coder 7B on the Spider held-out 500,
  A against F without C2.** Ollama on the CPU, temperature 0. F without C2 is the configuration
  frozen for hosted models (C1, C3, C4, one answer: `--joins off --local-repair on --examples 3
  --columns exact`). F for a model on the user's machine adds C2, five answers; from the 1.5B test
  runs (mean time per answer about 10 times A's) that would be about 2.5 to 4 minutes an answer
  with 7B on this CPU and 21 to 35 hours for the 500 questions, which no user of the app would
  wait for, so a 7B user would run F without C2. It answers whether C1, C3 and C4 help a mid-sized
  open model. 7B was not run on the tuning set, so nothing was tuned on it. H1 to H3 as above;
  H1 for 7B joins the Holm family, now three tests (DeepSeek, 1.5B, 7B). Files: the frozen copy of
  the app (port 5178; `agent.js`, `examples.js`, `llm.js` and `spider-train.json` checked again at
  about 19:20 against the hashes above), `eval/spider/run.mjs` 80500ad331aab8ac, `sample-heldout.json`
  d169f147295c2b9a. A first, then F, one at a time, with nothing else heavy on the CPU. The laptop
  was on battery at 17% at 19:20, so the runs wait for mains power; it was plugged in and A started
  at 19:24.
- **2026-12-14, 22:50. 7B F run stopped by a power event; run again unchanged.** A finished at 21:27:43
  (342/500 strict, 68.4%), before anything happened. F started at 21:27:44 and had answered 133
  questions when, at 22:41:02, Windows logged a power source change (the charger was disconnected)
  and the laptop entered Modern Standby at 22:41:08 and left it at 22:41:11. The page reloaded, the
  retry in `run.mjs` met the reload too, and the run ended at 22:41:16 with "Execution context was
  destroyed" and no result file. The 133 answers were never scored and are not used. F is run again
  from the start, with no change to the app, `run.mjs`, the sample or the command, once the laptop
  is on mains power again; the stopped log is kept outside the repo.
- **2026-12-15, 00:55. 7B F stopped a second time; `run.mjs` made to resume, F run again.** The rerun
  started at 23:00:59 and had answered 173 questions when, at 00:48:50, opening the app for the next
  database (`page.goto`) passed its 30 s limit. Windows logged no power or sleep event; free memory
  was about 5.6 GB with 5.9 GB compressed, as the 7B model and the browser share the laptop's RAM.
  The run ended with no result file; its answers were never scored and are not used. `run.mjs` now
  (1) tries opening the app three times, with 120 s each, and (2) saves every finished database to
  `results/<stem>.partial.json`, so that `--resume` starts again after the last database saved; the
  file is removed when the run ends. Each database was already asked in a fresh browser profile with
  no history, so a resumed run asks the same prompts as one that never stopped; the database a stop
  interrupts is asked again from its first question. Whether to resume depends only on the run
  stopping, never on its answers. Checked on three tuning-set databases with the 1.5B model, a run
  stopped after the first and resumed (output removed). New hash: `run.mjs` ab421f7667bba086; the
  app, the sample and the command are unchanged. F is run again from the start with `--resume`, at
  most six attempts, each waiting for mains power; any database asked again is listed here after.
- **2026-12-15, 01:53–01:56. CPU shared during the 7B F run:** the thesis was compiled once (LuaLaTeX
  in Docker, limited to 2 CPUs) while F was running; answer times in that window may be longer.
- **2026-12-15, 01:50. 7B F attempt 1 stopped by Modern Standby; attempt 2 resumed.** The laptop
  entered Modern Standby at 01:49:55 (left it at 01:50:47); the page reloaded and attempt 1 ended at
  01:50:01 during `cre_Doc_Template_Mgt`, after 4 databases (86 questions) had been saved. Attempt 2
  started at 01:50:33 with `--resume`, kept those 4 databases and asked `cre_Doc_Template_Mgt` again
  from its first question. Databases asked again: `cre_Doc_Template_Mgt`.
- **2026-12-15, 04:57. 7B held-out result (A against F without C2), Spider held-out 500.** Attempt 2
  ended at 04:57:24 with no further stop: no retry of opening the app, 414 answers in attempt 2 plus
  the 86 saved from attempt 1, 500 in all. Databases asked again: `cre_Doc_Template_Mgt` only.
  Strict, all questions (H1): 68.4% → 71.6% (48 gained, 32 lost, exact McNemar p = 0.093; +3.2
  points, 95% CI −0.3 to +6.7). H2, gold query joins tables: 49.7% → 57.3% (26 gained, 13 lost,
  p = 0.053). H3, one table: 78.1% → 79.0% (22 gained, 19 lost, p = 0.76; 95% CI of the difference
  −2.9 to +4.7). Lenient, all questions: 71.8% → 74.4% (44 gained, 31 lost, p = 0.17). Answers with
  no query: 49 in A, 39 in F. Median time per answer: 8.8 s in A, 25.4 s in F. **Holm across the
  three H1 tests:** DeepSeek raw p = 1.6 × 10⁻³⁷ (adjusted 4.9 × 10⁻³⁷), 1.5B 4.8 × 10⁻⁵ (adjusted
  9.5 × 10⁻⁵), 7B 0.093 (adjusted 0.093). H1 holds for DeepSeek and 1.5B and is not shown for 7B;
  H2 is not shown for 7B; H3 holds for 7B (no drop, interval as above). Comparison:
  `results/compare-test-spider500-7b.md`.
