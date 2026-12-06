/* Comparing a query result with the gold result, shared by the assistant evaluations. */

/* Numbers to two decimals, text trimmed, NULL as one symbol. */
export function norm(value) {
  if (value === null || value === undefined) return "∅";
  if (typeof value === "boolean") return String(value);
  const text = String(value).trim();
  if (typeof value === "number" || /^-?\d+(\.\d+)?$/.test(text)) {
    const number = Number(text);
    const fixed = Number.isInteger(number) ? String(number) : number.toFixed(2);
    return fixed === "-0.00" ? "0.00" : fixed;
  }
  return text;
}

const column = (result, index) => result.rows.map((row) => norm(row[index]));
const bag = (values) => [...values].sort().join("\u0001");

/* The gold result is matched when some distinct columns of the prediction, in
 * some order, hold exactly the gold rows (as a multiset, or in order when the
 * question asks for an order). Extra columns — a count beside the answer, say —
 * are allowed ("lenient"); "strict" also needs the same number of columns. */
export function match(gold, predicted, ordered) {
  if (!predicted || gold.rows.length !== predicted.rows.length) return { strict: false, lenient: false };
  const width = predicted.columns.length;
  const candidates = gold.columns.map((_, g) => {
    const wanted = bag(column(gold, g));
    return Array.from({ length: width }, (_, p) => p).filter((p) => bag(column(predicted, p)) === wanted);
  });
  const goldRows = gold.rows.map((row) => row.map(norm).join("\u0002"));
  const target = ordered ? goldRows.join("\n") : [...goldRows].sort().join("\n");
  const tryAssign = (g, used) => {
    if (g === gold.columns.length) {
      const rows = predicted.rows.map((row) => used.map((p) => norm(row[p])).join("\u0002"));
      return (ordered ? rows.join("\n") : rows.sort().join("\n")) === target;
    }
    return candidates[g].some((p) => !used.includes(p) && tryAssign(g + 1, [...used, p]));
  };
  const lenient = tryAssign(0, []);
  return { strict: lenient && width === gold.columns.length, lenient };
}
