/* Numbers in an answer's text that nothing backs.
 *
 * The model writes its text before any query runs, so a number it states there
 * was not computed from the data — unless it was already in the question, the
 * tables' names and columns, an "Assumption:" line, or the SQL itself (a
 * threshold such as "rating below 3" describes the query, not its result).
 * Plain module with no imports: the evaluation in eval/assistant uses it too. */

const NUMBER = /\d+(?:[.,]\d+)?/g;
const CODE = /```[\s\S]*?(```|$)/g;

export function unverifiedNumbers(reply, question, tables) {
  const code = (reply.match(CODE) || []).join(" ");
  const prose = reply
    .replace(CODE, " ")
    .replace(/`[^`]*`/g, " ")
    .split("\n")
    .filter((line) => !/^\s*(assumption|giả định)\s*:/i.test(line))
    .map((line) => line.replace(/^\s*(#+\s*)?(\*\*)?\d+[.)]\s+/, ""))
    .join("\n");
  const schema = tables.flatMap((table) => [table.table_name, ...(table.columns || []).map((column) => column.name)]);
  const known = new Set([question, code, ...schema].join(" ").match(NUMBER) || []);
  return [...new Set((prose.match(NUMBER) || []).filter((number) => !known.has(number)))];
}
