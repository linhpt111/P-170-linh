/* Column actions from the grid header: each one is a single SQL statement run
 * on the workspace table, so what changed is always something the analyst could
 * have typed in the SQL editor (and can find again in the query history). */

import { quoteIdent } from "../sql/sqlText.js";

export function columnActionItems(column, { table, run, ask, confirm }) {
  const col = quoteIdent(column.name);
  const items = [
    {
      label: "Rename column…",
      onClick: async () => {
        const name = await ask({ title: `Rename ${column.name}`, label: "New name", initial: column.name, confirm: "Rename" });
        if (name && name !== column.name) run(`ALTER TABLE ${table} RENAME COLUMN ${col} TO ${quoteIdent(name)};`, `Renamed to ${name}`);
      },
    },
  ];
  const conversions = [
    ["numeric", "Convert to number", "DOUBLE"],
    ["date", "Convert to date-time", "TIMESTAMP"],
    ["text", "Convert to text", "VARCHAR"],
    ["boolean", "Convert to true/false", "BOOLEAN"],
  ];
  for (const [kind, label, type] of conversions) {
    if (column.kind === kind) continue;
    items.push({
      label,
      onClick: async () => {
        const ok = await confirm({
          title: `${label}?`,
          message: `Values of ${column.name} that cannot be read as ${type} become empty (NULL).`,
          confirmLabel: "Convert",
          danger: false,
        });
        if (ok) run(`ALTER TABLE ${table} ALTER ${col} SET DATA TYPE ${type} USING TRY_CAST(${col} AS ${type});`, `${column.name} is now ${type}`);
      },
    });
  }
  if (column.kind === "text") {
    items.push(
      { label: "Trim spaces", onClick: () => run(`UPDATE ${table} SET ${col} = trim(${col}) WHERE ${col} <> trim(${col});`, "Trimmed") },
      { label: "Empty text to NULL", onClick: () => run(`UPDATE ${table} SET ${col} = NULL WHERE trim(${col}) = '';`, "Empty values cleared") },
    );
  }
  items.push({
    label: "Fill missing values…",
    onClick: async () => {
      const value = await ask({ title: `Fill missing ${column.name}`, label: "Value for empty cells", confirm: "Fill" });
      if (value === null || value === undefined) return;
      const literal = column.kind === "numeric" && Number.isFinite(Number(value)) ? String(Number(value)) : `'${String(value).replace(/'/g, "''")}'`;
      run(`UPDATE ${table} SET ${col} = ${literal} WHERE ${col} IS NULL;`, "Missing values filled");
    },
  });
  items.push({
    label: "Delete column",
    danger: true,
    onClick: async () => {
      const ok = await confirm({ title: `Delete ${column.name}?`, message: "The column and its values are removed from the table." });
      if (ok) run(`ALTER TABLE ${table} DROP COLUMN ${col};`, `Deleted ${column.name}`);
    },
  });
  return items;
}
