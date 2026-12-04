/* MotherDuck, DuckDB in the cloud, read from the browser with its own client.
 *
 * The client runs a second DuckDB-WASM attached to the analyst's MotherDuck
 * account (it needs the page to be cross-origin isolated). A table is copied
 * out as CSV and loaded into the local database, where DuckDB infers the types
 * again; the token never leaves the browser except to MotherDuck itself. */

let client = null;
let tokenInUse = null;

async function connect(token) {
  if (!token) throw new Error("Paste a MotherDuck access token first.");
  if (typeof self !== "undefined" && !self.crossOriginIsolated) {
    throw new Error("MotherDuck needs a cross-origin isolated page; reload VDAgent from its own server.");
  }
  const motherduck = await import("@motherduck/wasm-client");
  if (client && tokenInUse !== token) {
    await motherduck.terminateDuckDB().catch(() => {});
    client = null;
  }
  if (!client) {
    client = motherduck.MDConnection.create({ mdToken: token });
    tokenInUse = token;
  }
  try {
    await client.isInitialized();
  } catch (error) {
    client = null;
    throw new Error(`Could not start MotherDuck: ${error?.message || error}`);
  }
  return client;
}

function text(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "object") return value.toString();
  return String(value);
}

async function evaluate(token, sql) {
  const connection = await connect(token);
  try {
    return await connection.evaluateQuery(sql);
  } catch (error) {
    throw new Error(error?.message || String(error));
  }
}

/* Tables in the account's databases, largest first within each database. */
export async function listMotherDuckTables(token) {
  const result = await evaluate(
    token,
    `SELECT database_name, schema_name, table_name, estimated_size
       FROM duckdb_tables()
      WHERE NOT internal AND database_name NOT IN ('memory', 'system', 'temp')
      ORDER BY database_name, schema_name, table_name`,
  );
  return result.data.toRows().map((row) => ({
    database: text(row.database_name),
    schema: text(row.schema_name),
    table: text(row.table_name),
    rows: Number(text(row.estimated_size) || 0),
  }));
}

/* The first `limit` rows of a table as CSV text, header first. */
export async function motherDuckTableCsv(token, { database, schema, table, limit }) {
  const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;
  const result = await evaluate(token, `SELECT * FROM ${quote(database)}.${quote(schema)}.${quote(table)} LIMIT ${Number(limit) || 100000}`);
  const names = result.data.columnNames();
  const escape = (value) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const lines = [names.map((name) => escape(String(name))).join(",")];
  for (let row = 0; row < result.data.rowCount; row += 1) {
    const cells = [];
    for (let column = 0; column < names.length; column += 1) cells.push(escape(text(result.data.value(column, row))));
    lines.push(cells.join(","));
  }
  return lines.join("\n");
}
