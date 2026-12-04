/* The assistant's loop: ask the model, run the SQL it wrote, show both.
 *
 * The model sees the structure of the tables in context (names, column types,
 * row counts) and the conversation — never the rows. Its SQL runs here, on
 * the browser's DuckDB, and the results appear under each query. A query that
 * fails gets one repair round, which sends the model only the SQL and DuckDB's
 * error message. */

import { streamChat, providerById } from "./llm.js";
import * as workspace from "../engine/workspace.js";
import { isReadStatement, splitStatements } from "../engine/sqlScript.js";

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
- Help only with the tables below, SQL and DuckDB, data analysis and data quality, charts and notebooks, and how to use VDAgent.
- Everything else is out of scope: personal life, relationships, health, news, general knowledge, other software, small talk. Do not answer it, give advice on it or ask about it. Reply with one short sentence in the user's language saying you only help with the data in VDAgent, then suggest one question about the tables.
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
- For a chart or a statistical model the user asks for, you may add one \`\`\`python block for the notebook: inside it \`df = await sql("SELECT ...")\` returns a pandas DataFrame, and pandas, numpy and matplotlib are available.
- Reply in the language the user writes in. Keep the prose short; the results speak for themselves.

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
    if (!language.startsWith("py")) blocks.push({ sql: match[2].trim(), index: match.index });
  }
  return blocks;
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

async function runAssistantQuery(sql) {
  return workspace.runQuery({ sql, limit: RESULT_ROWS, source: "assistant" });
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
    const query = { sql: block.sql, title: titleBefore(reply, block.index), primary: position === 0, result: null, error: null, blocked: false };
    if (!readOnly(block.sql)) {
      query.blocked = true;
      query.error = "Only read-only queries run automatically. Open it in the SQL editor to run it yourself.";
    } else {
      try {
        query.result = await runAssistantQuery(block.sql);
      } catch (problem) {
        const repaired = await repair({ apiBase, llm, sql: block.sql, error: problem.message, signal, onStage });
        if (repaired && readOnly(repaired)) {
          try {
            query.result = await runAssistantQuery(repaired);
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
  return { reply, queries, provider: provider.label, model, mode: "llm" };
}

async function repair({ apiBase, llm, sql, error, signal, onStage }) {
  onStage?.("Fixing a query that failed");
  try {
    const text = await streamChat({
      llm,
      apiBase,
      signal,
      messages: [
        { role: "system", content: "You fix DuckDB SQL. Reply with the corrected query only, in one ```sql block." },
        { role: "user", content: `This DuckDB query failed:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nError: ${error}\n\nReturn the corrected query.` },
      ],
    });
    return sqlBlocks(text)[0]?.sql || null;
  } catch (problem) {
    if (problem.name === "AbortError") throw problem;
    return null;
  }
}
