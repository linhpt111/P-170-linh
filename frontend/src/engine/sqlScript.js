/* Splitting a SQL script into statements, and telling reads from writes.
 *
 * The splitter understands '...' strings, "..." identifiers, -- and block
 * comments and $tag$ ... $tag$ bodies, so a semicolon inside any of them does
 * not end a statement. */

const READ_KEYWORDS = new Set(["SELECT", "WITH", "FROM", "VALUES", "TABLE", "SHOW", "DESCRIBE", "DESC", "SUMMARIZE", "EXPLAIN", "PIVOT", "UNPIVOT"]);
const WRITE_KEYWORDS = new Set(["CREATE", "DROP", "ALTER", "INSERT", "UPDATE", "DELETE", "COPY", "MERGE", "TRUNCATE", "ATTACH", "DETACH", "IMPORT"]);

export function splitStatements(sql) {
  const statements = [];
  let start = 0;
  let index = 0;
  const length = sql.length;
  while (index < length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === "'" || char === '"') {
      index = skipQuoted(sql, index, char);
    } else if (char === "-" && next === "-") {
      const end = sql.indexOf("\n", index);
      index = end === -1 ? length : end + 1;
    } else if (char === "/" && next === "*") {
      const end = sql.indexOf("*/", index + 2);
      index = end === -1 ? length : end + 2;
    } else if (char === "$") {
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(index));
      if (tag) {
        const end = sql.indexOf(tag[0], index + tag[0].length);
        index = end === -1 ? length : end + tag[0].length;
      } else {
        index += 1;
      }
    } else if (char === ";") {
      push(statements, sql.slice(start, index));
      index += 1;
      start = index;
    } else {
      index += 1;
    }
  }
  push(statements, sql.slice(start));
  return statements;
}

function skipQuoted(sql, index, quote) {
  let position = index + 1;
  while (position < sql.length) {
    if (sql[position] === quote) {
      if (sql[position + 1] === quote) position += 2; // doubled quote is an escape
      else return position + 1;
    } else {
      position += 1;
    }
  }
  return sql.length;
}

function push(statements, text) {
  const trimmed = text.trim();
  if (trimmed && stripComments(trimmed)) statements.push(trimmed);
}

/* The statement without leading comments, whitespace or opening brackets. */
export function stripComments(statement) {
  let text = statement;
  for (;;) {
    const before = text;
    text = text.replace(/^\s+/, "").replace(/^--[^\n]*(\n|$)/, "").replace(/^\/\*[\s\S]*?\*\//, "");
    if (text === before) return text;
  }
}

/* SELECT, CREATE, INSERT … — the statement's leading keyword, upper-cased. */
export function statementType(statement) {
  const head = stripComments(statement).replace(/^\(+\s*/, "");
  const word = (/^[A-Za-z_]+/.exec(head) || ["OTHER"])[0].toUpperCase();
  if (word === "WITH") {
    // A CTE can front a write: WITH ... INSERT/UPDATE/DELETE.
    const write = /\)\s*(INSERT|UPDATE|DELETE)\b/i.exec(head);
    return write ? write[1].toUpperCase() : "SELECT";
  }
  return READ_KEYWORDS.has(word) && word !== "WITH" ? (word === "DESC" ? "DESCRIBE" : word) : word;
}

export function isReadStatement(statement) {
  return READ_KEYWORDS.has(statementType(statement));
}

/* Whether the result can be wrapped as SELECT ... FROM (statement). */
export function isSelectLike(statement) {
  return ["SELECT", "FROM", "VALUES", "TABLE", "PIVOT", "UNPIVOT"].includes(statementType(statement));
}

export function changesTables(statements) {
  return statements.some((statement) => WRITE_KEYWORDS.has(statementType(statement)));
}

/* The query without a trailing semicolon, ready to nest in a subquery. */
export function bareQuery(statement) {
  return statement.trim().replace(/;\s*$/, "");
}
