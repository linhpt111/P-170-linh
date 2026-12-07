/* The assistant's loop: ask the model, run the SQL it wrote, show both.
 *
 * The model sees the structure of the tables in context (names, column types,
 * row counts) and the conversation — never the rows. Its SQL runs here, on
 * the browser's DuckDB, and the results appear under each query. A query that
 * fails gets one repair round, which sends the model the same structure, the
 * relationships found between the tables, the SQL and DuckDB's error message
 * with any value from the data taken out. */

import { streamChat, providerById } from "./llm.js";
import * as workspace from "../engine/workspace.js";
import { findRelationships } from "../engine/relations.js";
import { isReadStatement, splitStatements } from "../engine/sqlScript.js";
import { unverifiedNumbers } from "./numbers.js";

const MAX_QUERIES = 3;
const RESULT_ROWS = 200;
const MAX_COLUMNS_PER_TABLE = 60;
export const FENCE = /```(sql|duckdb|python|py)?\s*\n([\s\S]*?)```/gi;

/* The model is told to stay on the user's data: a small model left to itself
 * chats about anything, and an answer about something else is not one this
 * workbench can check by running SQL. */
export function systemPrompt(tables) {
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
- Use only the tables and columns listed under "Tables". Wrap identifiers in double quotes exactly as listed.
- Write read-only SQL only (SELECT, WITH, SUMMARIZE, DESCRIBE). Never create, change or delete data.
- Put each query in its own \`\`\`sql fenced block, at most ${MAX_QUERIES} queries. Put the query that answers the question first.
- Before each query write one short numbered heading saying what it shows, e.g. "1. Revenue by region".
- Prefer aggregates to raw rows. Add LIMIT 100 to any query that could return many rows.
- If the question cannot be answered from these tables, say so and suggest what could be asked instead.
- You write before any query runs, so you have not seen the results. Never state numbers, totals or findings in your text; say what each query shows and let its result, shown under it, give the answer.
- If the question leaves a choice open (which period, what "top" or "active" means, which column), make the most reasonable choice and state it in one line starting with "Assumption:". If no reasonable choice exists, ask one short question instead of writing SQL.
- For a chart or a statistical model the user asks for, you may add one \`\`\`python block for the notebook: inside it \`df = await sql("SELECT ...")\` returns a pandas DataFrame, and pandas, numpy and matplotlib are available.
- Reply in the language the user writes in. Keep the prose short.

Tables:
${describeTables(tables)}

Answer only questions about these tables, their data or VDAgent.`;
}

function describeTables(tables) {
  if (!tables.length) return "(no tables yet — ask the user to import one)";
  return tables
    .map((table) => {
      const columns = (table.columns || []).slice(0, MAX_COLUMNS_PER_TABLE).map((column) => `"${column.name}" ${column.type}`);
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

function readOnly(sql) {
  const statements = splitStatements(sql);
  return statements.length > 0 && statements.every(isReadStatement);
}

/* The assistant's queries stop after this long, or when the analyst presses Stop:
 * a runaway query (an accidental cross join) would otherwise hold the engine. */
export const QUERY_TIMEOUT_MS = 30_000;

export async function runAssistantQuery(sql, signal) {
  return workspace.runQuery({ sql, limit: RESULT_ROWS, source: "assistant", timeoutMs: QUERY_TIMEOUT_MS, signal });
}

/* Ask once; returns { reply, queries, provider, model }. `onDelta` sees the reply grow. */
export async function askAssistant({ apiBase, llm, message, history, tables, signal, onDelta, onProgress, onStage }) {
  const provider = providerById(llm.provider);
  const model = llm.model || provider.defaultModel;
  const messages = [{ role: "system", content: systemPrompt(tables) }, ...history, { role: "user", content: message }];
  const reply = await streamChat({ llm, apiBase, messages, signal, onDelta, onProgress });

  const queries = [];
  const blocks = sqlBlocks(reply).slice(0, MAX_QUERIES);
  for (const [position, block] of blocks.entries()) {
    onStage?.(`Running query ${position + 1} of ${blocks.length}`);
    const query = { sql: block.sql, title: block.heading || titleBefore(reply, block.index), primary: position === 0, result: null, error: null, blocked: false };
    if (!readOnly(block.sql)) {
      query.blocked = true;
      query.error = "Only read-only queries run automatically. Open it in the SQL editor to run it yourself.";
    } else {
      try {
        query.result = await runAssistantQuery(block.sql, signal);
      } catch (problem) {
        if (problem.name === "AbortError") throw problem;
        // A query that ran out of time is not wrong, only too heavy; a rewrite would likely run as long.
        if (problem.name === "QueryStopped") {
          query.error = problem.message;
          queries.push(query);
          continue;
        }
        const repaired = await repair({ apiBase, llm, sql: block.sql, error: problem.message, tables, signal, onStage });
        if (repaired && readOnly(repaired)) {
          try {
            query.result = await runAssistantQuery(repaired, signal);
            query.sql = repaired;
            query.repaired = true;
          } catch (again) {
            query.error = again.message;
          }
        } else {
          query.error = problem.message;
        }
      }
    }
    queries.push(query);
  }
  return { reply, queries, unverified: unverifiedNumbers(reply, message, tables), provider: provider.label, model, mode: "llm" };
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

async function repair({ apiBase, llm, sql, error, tables, signal, onStage }) {
  onStage?.("Fixing a query that failed");
  try {
    // Finding them reads the tables but sends nothing; if it fails, the round goes without them.
    const relationships = await findRelationships(tables).catch(() => []);
    const text = await streamChat({ llm, apiBase, signal, messages: repairMessages({ sql, error, tables, relationships }) });
    return sqlBlocks(text)[0]?.sql || null;
  } catch (problem) {
    if (problem.name === "AbortError") throw problem;
    return null;
  }
}
