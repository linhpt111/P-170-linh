/* The assistant's loop: ask the model, run the SQL it wrote, show both.
 *
 * The model sees the structure of the tables in context (names, column types,
 * row counts) and the conversation — never the rows. Its SQL runs here, on the browser's DuckDB, and
 * the results appear under each query; a column name with spaces the model left
 * unquoted is quoted first. A query that fails gets one repair round, which sends
 * the model the same structure and relationships, the SQL and DuckDB's error
 * message with any value from the data taken out. */

import { streamChat, providerById } from "./llm.js";
import * as workspace from "../engine/workspace.js";
import { findRelationships } from "../engine/relations.js";
import { isReadStatement, splitStatements } from "../engine/sqlScript.js";
import { unverifiedNumbers } from "./numbers.js";
import { scopeReply } from "./scope.js";
import { examplesFor } from "./examples.js";

const MAX_QUERIES = 3;
const RESULT_ROWS = 200;
const MAX_COLUMNS_PER_TABLE = 60;
const MAX_JOINS = 40;
// The first question waits this long for the relationships; past it, it goes without them and
// the lookup finishes in the background for the next question.
const RELATIONSHIPS_WAIT_MS = 4000;
/* How the relationships reach the first prompt: false (the repair round only), "list" or
 * "inline". Off: on the 300 Spider tuning questions (eval/PROTOCOL.md) neither way raised
 * execution accuracy, with Qwen2.5-Coder 1.5B or DeepSeek, and the list lowered it on
 * single-table questions, where the model joined tables it did not need. */
export const JOINS_IN_PROMPT = false;
/* The configuration kept after the Spider tuning set and frozen before the test sets
 * (eval/PROTOCOL.md, 2026-12-14). The evaluation scripts pass every switch, so they can still run
 * the earlier configuration (all off, one answer) to compare. */
// The local fixes before the repair round (repairLocally below).
export const LOCAL_REPAIR = true;
/* Self-consistency (chooseByResults below): how many answers to write for one question, the
 * first at temperature 0 and the others sampled at SAMPLE_TEMPERATURE. Five for a model on the
 * user's machine, where an answer costs no fee and the vote gained 4.3 points with Qwen2.5-Coder
 * 1.5B; one for a hosted model, where it gained nothing and would cost five times the tokens. */
export const SAMPLES = 1;
export const LOCAL_SAMPLES = 5;
const LOCAL_PROVIDERS = new Set(["webllm", "ollama"]);
const SAMPLE_TEMPERATURE = 0.7;
// Dynamic few-shot (examples.js): how many worked examples from other databases go in the prompt; 0 for none.
export const EXAMPLES = 3;
/* A rule that the first query selects only what the question asks for. Without it a model adds
 * columns of its own (an id, a count, a second name), and an answer with the right rows reads as
 * another answer. */
export const EXACT_COLUMNS = true;

/* How many answers to choose among for this provider when the caller does not say. */
export function samplesFor(providerId) {
  return LOCAL_PROVIDERS.has(providerId) ? LOCAL_SAMPLES : SAMPLES;
}
export const FENCE = /```(sql|duckdb|python|py)?\s*\n([\s\S]*?)```/gi;

/* The model is told to stay on the user's data: a small model left to itself
 * chats about anything, and an answer about something else is not one this
 * workbench can check by running SQL. Messages plainly not about the data do
 * not reach the model at all (scope.js).
 *
 * On several tables the commonest mistake is a column taken from the wrong
 * table, so the relationships found in the data go in with the structure. They
 * are pairs of column names; with none, the prompt is as before. Two ways are
 * kept for the evaluation (eval/spider/run.mjs --joins): "list" adds the join
 * conditions under the tables, "inline" marks each referencing column with the
 * key it holds values of, as a foreign key in a CREATE TABLE would. */
export function systemPrompt(tables, relationships = [], style = "list", examples = [], { exactColumns = false } = {}) {
  const joins = relationships.slice(0, MAX_JOINS);
  const inline = style === "inline" && joins.length > 0;
  const joinRule = !joins.length
    ? ""
    : inline
      ? `\n- A column marked → "table"."column" holds values of that key. Join on it only when the question needs a column of the other table; when one table has every column the question needs, use that table alone.`
      : `\n- When the question needs columns from more than one table, check which table each column is in, and join the tables on the conditions listed under "Joins".`;
  const joinList =
    joins.length && !inline
      ? `\n\nJoins (found in the data: the column on the left holds values of the key on the right):\n${joins.map((item) => `- ${item.join}`).join("\n")}`
      : "";
  const exampleRule = examples.length
    ? `\n- The examples under "Examples" are questions on other databases with the SQL that answers them. Follow their form where it fits, but use only the tables and columns under "Tables".`
    : "";
  const exampleList = examples.length
    ? `Examples (other databases, not the user's):\n${examples.map((item) => `Question: ${item.question}\nSQL: ${item.sql}`).join("\n\n")}\n\n`
    : "";
  const references = new Map(inline ? joins.map((item) => [`${item.from.table}\u0000${item.from.column}`, `"${item.to.table}"."${item.to.column}"`]) : []);
  return `You are the data assistant of VDAgent, a data workbench. You answer questions about the user's tables by writing DuckDB SQL; the application runs every query you write and shows its result directly under it. You never see the data itself, only the table structure below.

Scope:
- Every question about the tables below is in scope, however short or casually phrased: counts, totals, averages, comparisons, rankings, filters, anything their columns can answer. Answer it with SQL. So are questions about SQL and DuckDB, data analysis and data quality, charts and notebooks, and how to use VDAgent.
- Decline only a message that has nothing to do with these: personal life, relationships, health, news, general knowledge, other software, small talk. Do not answer it, give advice on it or ask about it. Reply with one short sentence in the user's language saying you only help with the data in VDAgent, then suggest one question about the tables.
- To a greeting or a question about yourself, say in one line that you are VDAgent's data assistant and answer questions about the user's tables with SQL.

Examples of out-of-scope messages:
User: tôi có vấn đề với người yêu
Assistant: Mình chỉ hỗ trợ phân tích dữ liệu trong VDAgent. Bạn thử hỏi: "Cột nào trong bảng còn thiếu giá trị?"
User: What should I cook tonight?
Assistant: I only help with the data in VDAgent. Try asking: "Which columns have missing values?"

Rules:
- Use only the tables and columns listed under "Tables". Wrap identifiers in double quotes exactly as listed.${joinRule}${exampleRule}
- Write read-only SQL only (SELECT, WITH, SUMMARIZE, DESCRIBE). Never create, change or delete data.
- Put each query in its own \`\`\`sql fenced block, at most ${MAX_QUERIES} queries. Put the query that answers the question first.${
    exactColumns
      ? `\n- The first query selects exactly what the question asks for, in the order it asks: no id, count, name or other column it did not ask for. Context that may help goes in a second query.`
      : ""
  }
- Before each query write one short numbered heading saying what it shows, e.g. "1. Revenue by region".
- Prefer aggregates to raw rows. Add LIMIT 100 to any query that could return many rows.
- If the question cannot be answered from these tables, say so and suggest what could be asked instead.
- You write before any query runs, so you have not seen the results. Never state numbers, totals or findings in your text; say what each query shows and let its result, shown under it, give the answer.
- If the question leaves a choice open (which period, what "top" or "active" means, which column), make the most reasonable choice and state it in one line starting with "Assumption:". If no reasonable choice exists, ask one short question instead of writing SQL.
- For a chart or a statistical model the user asks for, you may add one \`\`\`python block for the notebook: inside it \`df = await sql("SELECT ...")\` returns a pandas DataFrame, and pandas, numpy and matplotlib are available.
- Reply in the language the user writes in. Keep the prose short.

${exampleList}Tables:
${describeTables(tables, references)}${joinList}

Answer only questions about these tables, their data or VDAgent.`;
}

function describeTables(tables, references = new Map()) {
  if (!tables.length) return "(no tables yet — ask the user to import one)";
  return tables
    .map((table) => {
      const columns = (table.columns || []).slice(0, MAX_COLUMNS_PER_TABLE).map((column) => {
        const target = references.get(`${table.table_name}\u0000${column.name}`);
        return `"${column.name}" ${column.type}${target ? ` → ${target}` : ""}`;
      });
      const more = (table.columns || []).length > MAX_COLUMNS_PER_TABLE ? `, … ${table.columns.length - MAX_COLUMNS_PER_TABLE} more` : "";
      return `- "${table.table_name}" (${Number(table.row_count || 0).toLocaleString("en-US")} rows): ${columns.join(", ")}${more}`;
    })
    .join("\n");
}

export function sqlBlocks(reply) {
  const blocks = [];
  FENCE.lastIndex = 0;
  let match;
  while ((match = FENCE.exec(reply))) {
    const language = (match[1] || "sql").toLowerCase();
    if (language.startsWith("py")) continue;
    const { sql, heading } = splitHeading(match[2]);
    blocks.push({ sql, heading, index: match.index });
  }
  return blocks;
}

/* Some models put the numbered heading inside the code block ("1. Revenue by
 * region" above the SELECT). It is not SQL, and left in it would fail the
 * read-only check, so it moves out of the query. */
function splitHeading(code) {
  const lines = code.trim().split("\n");
  let heading = null;
  while (lines.length > 1 && /^\s*(#+\s+|\d+[.)]\s+\S|\*\*\S)/.test(lines[0])) {
    heading = lines.shift().replace(/^[#*\s]+|[*:\s]+$/g, "").trim();
  }
  return { sql: lines.join("\n").trim(), heading };
}


/* The heading the model wrote just above a block, e.g. "1. Revenue by region". */
function titleBefore(reply, index) {
  const before = reply.slice(0, index).trimEnd().split("\n").filter((line) => line.trim());
  const last = (before[before.length - 1] || "").replace(/^[#*\s]+|[*:\s]+$/g, "").trim();
  return last && last.length <= 120 ? last : null;
}

/* A small model often writes a column name that has spaces without its quotes
 * (SUM(Annual Leave Entitlement)), and DuckDB cannot read it. Such names are put
 * in quotes before the query runs. Quoted names, strings and comments are left
 * as they are. */
const QUOTED_OR_COMMENT = /('(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/)/;
const key = (name) => name.trim().toLowerCase().replace(/\s+/g, " ");

export function quoteNames(sql, tables) {
  const names = new Map();
  for (const table of tables) for (const column of table.columns || []) if (/\s/.test(column.name.trim())) names.set(key(column.name), column.name);
  if (!names.size) return sql;
  const pattern = [...names.values()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"))
    .join("|");
  const bare = new RegExp(`(?<![\\p{L}\\p{N}_"])(?:${pattern})(?![\\p{L}\\p{N}_"])`, "giu");
  return sql
    .split(QUOTED_OR_COMMENT)
    .map((part, index) => (index % 2 ? part : part.replace(bare, (found) => `"${(names.get(key(found)) || found).replace(/"/g, '""')}"`)))
    .join("");
}

function readOnly(sql) {
  const statements = splitStatements(sql);
  return statements.length > 0 && statements.every(isReadStatement);
}

/* Local repair: two mistakes a small model often makes are put right here, from DuckDB's error
 * and the table structure alone, before the repair round and without asking the model:
 * - a column taken from the wrong table of a join (Table "T2" does not have a column named
 *   "Model"), when exactly one other table of the query has that column: the column is taken
 *   from that table instead;
 * - a string written in double quotes, as SQLite accepts and DuckDB reads as a name
 *   (WHERE "Nationality" != "USA"), when it is compared with something and is no table or
 *   column name: it is written in single quotes.
 * Anything else, or a case with more than one reading, is left to the repair round. */
const SINGLE_QUOTED_OR_COMMENT = /('(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/)/;
const NAME = String.raw`"(?:[^"]|"")+"|[\p{L}_][\p{L}\p{N}_$]*`;
const NOT_ALIASES = new Set(
  "on using where group order limit offset join inner left right full cross natural outer semi anti positional asof union except intersect having window qualify lateral select from tablesample".split(" "),
);
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const unquote = (name) => (name.startsWith('"') ? name.slice(1, -1).replace(/""/g, '"') : name);
const lower = (text) => text.toLowerCase();

/* Apply `change` to the parts of the query outside string literals and comments. */
function outsideStrings(sql, change) {
  return sql
    .split(SINGLE_QUOTED_OR_COMMENT)
    .map((part, index) => (index % 2 ? part : change(part)))
    .join("");
}

/* The tables a query reads after FROM and JOIN, by the name it refers to them with. */
export function tablesInQuery(sql, tables) {
  const byName = new Map(tables.map((table) => [lower(table.table_name), table]));
  const text = sql.split(SINGLE_QUOTED_OR_COMMENT).map((part, index) => (index % 2 ? " ".repeat(part.length) : part)).join("");
  const found = new Map();
  // The alias is looked at, not taken: a table without one is followed by the next JOIN.
  const pattern = new RegExp(String.raw`\b(?:from|join)\s+(${NAME})(?=(?:\s+(?:as\s+)?(${NAME}))?)`, "giu");
  for (const match of text.matchAll(pattern)) {
    const table = byName.get(lower(unquote(match[1])));
    if (!table) continue;
    const alias = match[2] && !NOT_ALIASES.has(lower(match[2])) ? match[2] : match[1];
    found.set(lower(unquote(alias)), { table, written: alias });
  }
  return found;
}

function rebindColumn(sql, error, tables) {
  const found = /Table "((?:[^"]|"")+)" does not have a column named "((?:[^"]|"")+)"/.exec(error);
  if (!found) return null;
  const wrong = found[1].replace(/""/g, '"');
  const column = found[2].replace(/""/g, '"');
  const owners = [...tablesInQuery(sql, tables)].filter(
    ([alias, { table }]) => alias !== lower(wrong) && (table.columns || []).some((entry) => lower(entry.name) === lower(column)),
  );
  if (owners.length !== 1) return null;
  const target = owners[0][1].written;
  const quotedOrNot = (name) => `(?:"${escapeRegex(name.replace(/"/g, '""'))}"|${/^[\p{L}_][\p{L}\p{N}_$]*$/u.test(name) ? escapeRegex(name) : "(?!)"})`;
  const reference = new RegExp(String.raw`(?<![\p{L}\p{N}_$".])${quotedOrNot(wrong)}(\s*\.\s*${quotedOrNot(column)})(?![\p{L}\p{N}_$"])`, "giu");
  const fixed = outsideStrings(sql, (part) => part.replace(reference, (whole, rest) => `${target}${rest}`));
  // A join condition on the wrong column (ON T1.x = T2.x, where T2 has no x) would become
  // T1.x = T1.x, always true: a cross join. That join is wrong, not the column's table.
  const bare = outsideStrings(fixed, (part) => part.replace(/"((?:[^"]|"")+)"/g, (whole, inner) => inner)).toLowerCase();
  if (/(?<![\p{L}\p{N}_$.])([\p{L}_][\p{L}\p{N}_$]*\s*\.\s*[\p{L}_][\p{L}\p{N}_$]*)\s*=\s*\1(?![\p{L}\p{N}_$])/u.test(bare.replace(/\s*\.\s*/g, "."))) return null;
  return fixed === sql ? null : { sql: fixed, rule: "column moved to its table" };
}

function singleQuoteString(sql, error, tables) {
  const found = /Referenced column "((?:[^"]|"")+)" not found in FROM clause/.exec(error);
  if (!found) return null;
  const word = found[1].replace(/""/g, '"');
  const names = new Set(tables.flatMap((table) => [table.table_name, ...(table.columns || []).map((column) => column.name)]).map(lower));
  if (names.has(lower(word))) return null;
  // Compared with something: after a comparison, or an item of an IN (...) list.
  const compared = (before) => {
    if (/(?:=|<>|<|>|\b(?:i?like|glob|similar\s+to))\s*$/i.test(before)) return true;
    if (!/[(,]\s*$/.test(before)) return false;
    let depth = 0;
    for (let index = before.length - 1; index >= 0; index -= 1) {
      if (before[index] === ")") depth += 1;
      else if (before[index] === "(") {
        if (depth === 0) return /\bin\s*$/i.test(before.slice(0, index));
        depth -= 1;
      }
    }
    return false;
  };
  // The one DuckDB names, and with it every other compared string the query wrote the same way
  // (the rest of an IN list), so that one round fixes them all.
  let named = false;
  const fixed = outsideStrings(sql, (part) =>
    part.replace(/"((?:[^"]|"")*)"/g, (whole, inner, offset) => {
      const text = inner.replace(/""/g, '"');
      // A name followed by a dot qualifies a column ("t"."x"): it is no string.
      if (names.has(lower(text)) || /^\s*\./.test(part.slice(offset + whole.length)) || !compared(part.slice(0, offset))) return whole;
      if (text === word) named = true;
      return `'${text.replace(/'/g, "''")}'`;
    }),
  );
  return named ? { sql: fixed, rule: "string in single quotes" } : null;
}

/* One local fix for a failed query and its error, or null when there is none to make. */
export function fixQueryLocally(sql, error, tables) {
  return rebindColumn(sql, error, tables) || singleQuoteString(sql, error, tables);
}

const LOCAL_ROUNDS = 3;

/* Up to LOCAL_ROUNDS local fixes, each run at once: { sql, result } when one runs, else the last
 * query tried and its error ({ sql, error, stopped } when it ran out of time), with the fixes made. */
async function repairLocally(sql, error, tables, signal) {
  const fixes = [];
  for (let round = 0; round < LOCAL_ROUNDS; round += 1) {
    const next = fixQueryLocally(sql, error, tables);
    if (!next) break;
    fixes.push(next.rule);
    sql = next.sql;
    try {
      return { sql, result: await runAssistantQuery(sql, signal), fixes };
    } catch (problem) {
      if (problem.name === "AbortError") throw problem;
      if (problem.name === "QueryStopped") return { sql, error: problem.message, fixes, stopped: true };
      error = problem.message;
    }
  }
  return { sql, error, fixes };
}

/* The assistant's queries stop after this long, or when the analyst presses Stop:
 * a runaway query (an accidental cross join) would otherwise hold the engine. */
export const QUERY_TIMEOUT_MS = 30_000;

export async function runAssistantQuery(sql, signal) {
  return workspace.runQuery({ sql, limit: RESULT_ROWS, source: "assistant", timeoutMs: QUERY_TIMEOUT_MS, signal });
}

/* The relationships between the tables in context, for the first prompt. Found once per table
 * shape and size (relations.js keeps them); one table alone is left as it is. A lookup that is
 * slow or fails gives none, and the question goes on without them. */
export async function relationshipsFor(tables) {
  if (tables.length < 2) return [];
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), RELATIONSHIPS_WAIT_MS);
  });
  try {
    return (await Promise.race([findRelationships(tables), late])) || [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/* Ask once; returns { reply, queries, provider, model, context }. `onDelta` sees the reply grow.
 * A message that is not about the data gets its reply from scope.js, without the model.
 * `joinsInPrompt` is how the relationships reach the first prompt: "list" (true), "inline", or
 * false, which leaves them to the repair round alone (the evaluation compares them).
 * `localRepair` turns the local fixes before the repair round on or off, and `samples` is how many
 * answers to choose among, `examples` how many worked examples go in the prompt, and `exactColumns`
 * whether the prompt asks for only the columns the question names (the same). */
export async function askAssistant({ apiBase, llm, message, history, tables, signal, onDelta, onProgress, onStage, joinsInPrompt = JOINS_IN_PROMPT, localRepair = LOCAL_REPAIR, samples = samplesFor(llm?.provider), examples = EXAMPLES, exactColumns = EXACT_COLUMNS }) {
  const outside = scopeReply(message, { tables, history });
  if (outside) {
    onDelta?.(outside.reply, outside.reply);
    return { reply: outside.reply, queries: [], unverified: [], provider: "VDAgent", model: "", mode: "scope" };
  }
  const provider = providerById(llm.provider);
  const model = llm.model || provider.defaultModel;
  const relationships = joinsInPrompt ? await relationshipsFor(tables) : null;
  const shown = examples > 0 ? await examplesFor(message, tables, examples) : [];
  const system = systemPrompt(tables, relationships || [], joinsInPrompt === "inline" ? "inline" : "list", shown, { exactColumns });
  const messages = [{ role: "system", content: system }, ...history, { role: "user", content: message }];
  const context = { joins: Math.min((relationships || []).length, MAX_JOINS), system_chars: system.length };
  if (examples > 0) context.examples = shown.map((item) => ({ db: item.db, score: item.score }));
  let reply = await streamChat({ llm, apiBase, messages, signal, onDelta, onProgress });
  // First queries already run while choosing among answers, by their SQL, so they do not run twice.
  let ran = new Map();
  if (samples > 1 && sqlBlocks(reply).length) {
    const chosen = await chooseByResults({ apiBase, llm, messages, reply, samples, tables, signal, onStage });
    ran = chosen.ran;
    context.vote = chosen.vote;
    if (chosen.reply !== reply) {
      reply = chosen.reply;
      onDelta?.("", reply);
    }
  }

  const queries = [];
  const blocks = sqlBlocks(reply).slice(0, MAX_QUERIES);
  for (const [position, block] of blocks.entries()) {
    onStage?.(`Running query ${position + 1} of ${blocks.length}`);
    const sql = quoteNames(block.sql, tables);
    const query = { sql, title: block.heading || titleBefore(reply, block.index), primary: position === 0, result: null, error: null, blocked: false };
    if (!readOnly(sql)) {
      query.blocked = true;
      query.error = "Only read-only queries run automatically. Open it in the SQL editor to run it yourself.";
    } else {
      try {
        query.result = ran.get(sql) || (await runAssistantQuery(sql, signal));
      } catch (problem) {
        if (problem.name === "AbortError") throw problem;
        // A query that ran out of time is not wrong, only too heavy; a rewrite would likely run as long.
        if (problem.name === "QueryStopped") {
          query.error = problem.message;
          queries.push(query);
          continue;
        }
        query.firstError = problem.message; // kept for the evaluation, which counts errors by kind
        let failed = { sql, error: problem.message };
        if (localRepair) {
          const local = await repairLocally(sql, problem.message, tables, signal);
          if (local.fixes.length) query.fixedLocally = local.fixes;
          if (local.result || local.stopped) {
            query.sql = local.sql;
            if (local.result) query.result = local.result;
            else query.error = local.error;
            queries.push(query);
            continue;
          }
          // The repair round starts from the query as far as it was fixed here.
          failed = local;
        }
        // None yet (one table, or a lookup still running) and the repair round looks them up itself, as before.
        const repaired = await repair({ apiBase, llm, sql: failed.sql, error: failed.error, tables, relationships: relationships?.length ? relationships : null, signal, onStage });
        if (repaired && readOnly(repaired)) {
          try {
            query.result = await runAssistantQuery(repaired, signal);
            query.sql = repaired;
            query.repaired = true;
          } catch (again) {
            // The error shown belongs to the query shown: the last one tried.
            query.sql = repaired;
            query.error = again.message;
          }
        } else {
          query.sql = failed.sql;
          query.error = failed.error;
        }
      }
    }
    queries.push(query);
  }
  return { reply, queries, unverified: unverifiedNumbers(reply, message, tables), provider: provider.label, model, mode: "llm", context };
}

/* Self-consistency: `samples` answers to the same messages, the first (`reply`) at temperature 0
 * and the others sampled, and the one whose first query's result most of them agree on. Each
 * first query runs here, on the user's data; one that fails, or is not read-only, has no vote.
 * Results are compared as sets of rows, by their values (numbers to 4 decimals), whatever the
 * columns are called. A tie goes to the earlier answer, so the answer at temperature 0 wins one;
 * when no query runs at all, it is kept and the repair round goes on from it. Nothing about the
 * results goes to the model: the extra answers are asked the same question. */
async function chooseByResults({ apiBase, llm, messages, reply, samples, tables, signal, onStage }) {
  const candidates = [reply];
  for (let index = 1; index < samples; index += 1) {
    onStage?.(`Writing answer ${index + 1} of ${samples} to compare`);
    try {
      candidates.push(await streamChat({ llm, apiBase, messages, signal, temperature: SAMPLE_TEMPERATURE, seed: index }));
    } catch (problem) {
      if (problem.name === "AbortError") throw problem; // one that fails is one answer fewer
    }
  }
  const ran = new Map();
  const groups = new Map();
  for (const [index, text] of candidates.entries()) {
    const block = sqlBlocks(text)[0];
    if (!block) continue;
    const sql = quoteNames(block.sql, tables);
    if (!readOnly(sql)) continue;
    if (!ran.has(sql)) {
      onStage?.(`Running the query of answer ${index + 1} of ${candidates.length}`);
      try {
        ran.set(sql, await runAssistantQuery(sql, signal));
      } catch (problem) {
        if (problem.name === "AbortError") throw problem;
        continue;
      }
    }
    const key = resultKey(ran.get(sql));
    groups.set(key, [...(groups.get(key) || []), index]);
  }
  let best = null;
  for (const members of groups.values()) if (!best || members.length > best.length || (members.length === best.length && members[0] < best[0])) best = members;
  const chosen = best ? best[0] : 0;
  return {
    reply: candidates[chosen],
    ran,
    vote: { answers: candidates.length, ran: [...groups.values()].flat().length, agreeing: best ? best.length : 0, groups: groups.size, chosen },
  };
}

function resultKey(result) {
  const value = (cell) => {
    if (typeof cell === "bigint") return Number(cell);
    if (typeof cell === "number") return Math.round(cell * 1e4) / 1e4;
    if (typeof cell === "string" && cell.trim() !== "" && Number.isFinite(Number(cell))) return Math.round(Number(cell) * 1e4) / 1e4;
    return cell instanceof Date ? cell.toISOString() : cell;
  };
  const rows = (result.rows || []).map((row) => JSON.stringify((Array.isArray(row) ? row : Object.values(row)).map(value))).sort();
  return `${(result.columns || []).length}|${rows.join("\n")}`;
}

/* DuckDB quotes values from the data in some errors ("Could not convert string
 * 'North ' to INT32"). What may stay: a string literal the query itself wrote
 * (the same quotes and all), a name the query uses as a whole word, a table or
 * column name, and DuckDB's own suggestion ("Did you mean "date_diff"?").
 * Anything else quoted came from the data and is taken out before the error
 * goes to the model. */
export function withoutValues(error, sql, tables) {
  const names = new Set(tables.flatMap((table) => [table.table_name, ...(table.columns || []).map((column) => column.name)]));
  const inQuery = (word) => new RegExp(`(^|[^\\p{L}\\p{N}_])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}_])`, "u").test(sql);
  const text = String(error);
  return text.replace(/'((?:[^'\n]|'')*)'|"((?:[^"\n]|"")*)"/g, (whole, single, double, offset) => {
    if (single !== undefined) return sql.includes(whole) || names.has(single) ? whole : "'…'";
    const suggestion = text.slice(Math.max(0, offset - 13), offset) === "Did you mean ";
    return names.has(double) || suggestion || (double && inQuery(double)) ? whole : '"…"';
  });
}

/* The repair round: the tables' structure, the relationships found between them as the
 * join conditions to write, the query that failed and its error — never a value. */
export function repairMessages({ sql, error, tables, relationships = [] }) {
  const links = relationships.length
    ? `\n\nRelationships found in the data (join the tables on these):\n${relationships.map((item) => `- ${item.join}`).join("\n")}`
    : "";
  return [
    {
      role: "system",
      content:
        "You fix DuckDB SQL. Use only the tables and columns listed. When a column you need is in another table, join that table on one of the listed relationships. Reply with the corrected query only, in one ```sql block.",
    },
    {
      role: "user",
      content: `Tables:\n${describeTables(tables)}${links}\n\nThis DuckDB query failed:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nError: ${withoutValues(error, sql, tables)}\n\nReturn the corrected query.`,
    },
  ];
}

async function repair({ apiBase, llm, sql, error, tables, relationships, signal, onStage }) {
  onStage?.("Fixing a query that failed");
  try {
    // Finding them reads the tables but sends nothing; if it fails, the round goes without them.
    const links = relationships || (await findRelationships(tables).catch(() => []));
    const text = await streamChat({ llm, apiBase, signal, messages: repairMessages({ sql, error, tables, relationships: links }) });
    const fixed = sqlBlocks(text)[0]?.sql;
    return fixed ? quoteNames(fixed, tables) : null;
  } catch (problem) {
    if (problem.name === "AbortError") throw problem;
    return null;
  }
}
