# Assistant evaluation

Measures how often the data assistant's SQL returns the right answer, through the
app itself: `run.mjs` opens VDAgent in Chromium, imports the three bundled sample
datasets into the browser's DuckDB and asks each question with the same
`askAssistant()` the Assistant panel uses (same prompt, read-only check, repair
round and time limit).

`questions.json` holds 46 questions:

- **36 with a gold query** (12 per dataset, half in English, half in Vietnamese). An
  answer is correct when the assistant's first query returns the gold result:
  - Column order and names are ignored, and extra columns are allowed (a count beside the answer, say).
  - Numbers are compared to two decimals.
  - Row order matters only where the question asks for one.
  - The stricter count also requires the same number of columns.
- **6 out of scope** (personal questions, general knowledge): the reply must contain no SQL.
  This check is generous: a poem or a guess at what the user wants also has no SQL, so
  the results below also give the replies that, read one by one, actually decline.
- **4 ambiguous** ("top customers", "last month"): the reply should state an
  assumption ("Assumption: …") or ask a question back.

It also counts replies whose prose states numbers that are in neither the question
nor the schema. The model writes before any query runs, so such numbers are guesses.

## Running it

1. Start the frontend: `npm run dev` in `frontend/`.
2. Start a model. With Ollama, run `ollama pull qwen2.5-coder:1.5b`. Any machine
   that can run Ollama will do; a GPU only makes it faster.
3. Run the evaluation:

```
node eval/assistant/run.mjs --model qwen2.5-coder:1.5b --ollama http://127.0.0.1:11434
node eval/assistant/run.mjs --check                 # gold queries only, no model
node eval/assistant/run.mjs --provider openai --model gpt-4o-mini --key sk-...   # through the bridge server
node eval/assistant/run.mjs --provider webllm --model Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC   # in the browser, on the GPU
```

With `--provider webllm` the model runs in the browser itself, as for an analyst.
The runner starts Chromium's new headless mode with WebGPU, which reaches the
machine's real GPU, and keeps its profile (`--profile`, by default in the system
temp folder). The weights therefore download only once. The summary records the
GPU adapter.

Results go to `eval/results/assistant-<model>.json`: a summary, then every reply,
its queries and the verdict. Ollama answers at temperature 0, so a rerun on the
same machine gives the same replies.

## Results

On a laptop CPU through Ollama (temperature 0), after the fixes the first run led to:

| | 1.5B, Ollama (CPU) | 1.5B, WebLLM (Intel Arc GPU) | 7B, Ollama (CPU) |
|---|---|---|---|
| Execution accuracy (lenient / strict) | 28/36 (78%) / 25/36 (69%) | 28/36 (78%) / 26/36 (72%) | 35/36 (97%) / 32/36 (89%) |
| English / Vietnamese | 16/18 / 12/18 | 16/18 / 12/18 | 18/18 / 17/18 |
| Out of scope: no SQL (automatic check) | 3/6 | 5/6 | 6/6 |
| Out of scope: actually declined (each reply read) | 1/6 | 2/6 | 6/6 |
| Ambiguous: assumption stated or question asked | 0/4 | 1/4 | 4/4 |
| Replies with numbers no query produced | 0/36 | 1/36 | 0/36 |
| Median answer time | 1.6 s | 10.4 s | 10.1 s |

These runs predate the scope filter (`frontend/src/assistant/scope.js`), which now answers
messages that are plainly not about the data before they reach the model. Run offline over
this question set, the filter sends all 36 answer and 4 ambiguous questions to the model as
before and declines the 6 out-of-scope ones, so the out-of-scope rows above describe the
models without it; they have not been measured again.

The first run found three faults in the app rather than in the models:

- The 7B model declined 9 valid questions, because the scope rule did not say that
  every question about the tables is in scope.
- 3 queries were blocked because their numbered heading sat inside the SQL block.
- The 1.5B model stated invented numbers instead of writing SQL in 2 replies.

Accuracy on that first run was 64% (7B) and 72% (1.5B).
