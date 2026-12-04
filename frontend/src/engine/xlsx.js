/* A small Excel (.xlsx) reader: each non-empty sheet becomes CSV text that
 * DuckDB reads like any other CSV.
 *
 * An .xlsx file is a zip of XML parts. The zip is read with the browser's own
 * DecompressionStream, the XML with DOMParser; dates are recognised from the
 * cell's number format, as Excel stores them as day counts. */

const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

export async function readWorkbook(buffer) {
  const zip = readZip(new Uint8Array(buffer));
  const text = async (path) => (zip.has(path) ? decode(await zip.get(path)()) : null);
  const workbookXml = await text("xl/workbook.xml");
  if (!workbookXml) throw new Error("This is not an Excel workbook (.xlsx).");
  const workbook = parse(workbookXml);
  const date1904 = workbook.getElementsByTagNameNS("*", "workbookPr")[0]?.getAttribute("date1904") === "1";
  const rels = parse((await text("xl/_rels/workbook.xml.rels")) || "<Relationships/>");
  const targets = new Map(
    Array.from(rels.getElementsByTagNameNS("*", "Relationship"), (rel) => [rel.getAttribute("Id"), rel.getAttribute("Target")]),
  );
  const shared = sharedStrings(await text("xl/sharedStrings.xml"));
  const dateStyles = dateStyleIndexes(await text("xl/styles.xml"));

  const sheets = [];
  for (const sheet of Array.from(workbook.getElementsByTagNameNS("*", "sheet"))) {
    const relId = sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const target = targets.get(relId);
    if (!target) continue;
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    const xml = await text(path);
    if (!xml) continue;
    const rows = sheetRows(parse(xml), shared, dateStyles, date1904);
    if (rows.length) sheets.push({ name: sheet.getAttribute("name") || `Sheet${sheets.length + 1}`, csv: toCsv(rows) });
  }
  return sheets;
}

/* ---- zip ------------------------------------------------------------------- */

function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      end = index;
      break;
    }
  }
  if (end < 0) throw new Error("This is not an Excel workbook (.xlsx).");
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const entries = new Map();
  for (let entry = 0; entry < count; entry += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.set(name, () => {
      const localName = view.getUint16(localOffset + 26, true);
      const localExtra = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + localName + localExtra;
      const data = bytes.subarray(start, start + compressedSize);
      if (method === 0) return Promise.resolve(data);
      if (method !== 8) return Promise.reject(new Error("The workbook uses an unsupported compression method."));
      return inflate(data);
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ---- XML parts ---------------------------------------------------------------- */

function decode(bytes) {
  return new TextDecoder("utf-8").decode(bytes);
}

function parse(xml) {
  return new DOMParser().parseFromString(xml, "application/xml");
}

function textOf(node) {
  // Rich text keeps its runs in <r><t>; phonetic hints (<rPh>) are not content.
  const parts = [];
  for (const t of Array.from(node.getElementsByTagNameNS("*", "t"))) {
    if (t.parentNode?.localName !== "rPh") parts.push(t.textContent);
  }
  return parts.join("");
}

function sharedStrings(xml) {
  if (!xml) return [];
  return Array.from(parse(xml).getElementsByTagNameNS("*", "si"), textOf);
}

function dateStyleIndexes(xml) {
  const indexes = new Set();
  if (!xml) return indexes;
  const doc = parse(xml);
  const custom = new Map(
    Array.from(doc.getElementsByTagNameNS("*", "numFmt"), (format) => [Number(format.getAttribute("numFmtId")), format.getAttribute("formatCode") || ""]),
  );
  const cellXfs = doc.getElementsByTagNameNS("*", "cellXfs")[0];
  if (!cellXfs) return indexes;
  Array.from(cellXfs.getElementsByTagNameNS("*", "xf")).forEach((xf, index) => {
    const id = Number(xf.getAttribute("numFmtId") || 0);
    if (DATE_FORMAT_IDS.has(id) || (custom.has(id) && isDateFormat(custom.get(id)))) indexes.add(index);
  });
  return indexes;
}

function isDateFormat(code) {
  // Drop quoted text, escaped characters and [colour]/[locale] tags before looking for date parts.
  const bare = code.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[[^\]]*\]/g, "");
  return /[dmyhs]/i.test(bare) && !/^[#0.,%\s]*$/.test(bare);
}

function columnIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref || "")?.[0] || "";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function sheetRows(doc, shared, dateStyles, date1904) {
  const rows = [];
  for (const row of Array.from(doc.getElementsByTagNameNS("*", "row"))) {
    const values = [];
    let next = 0;
    for (const cell of Array.from(row.getElementsByTagNameNS("*", "c"))) {
      const ref = cell.getAttribute("r");
      const index = ref ? columnIndex(ref) : next;
      next = index + 1;
      values[index] = cellValue(cell, shared, dateStyles, date1904);
    }
    if (values.some((value) => value !== undefined && value !== null && value !== "")) rows.push(values);
  }
  return rows;
}

function cellValue(cell, shared, dateStyles, date1904) {
  const type = cell.getAttribute("t") || "n";
  const raw = cell.getElementsByTagNameNS("*", "v")[0]?.textContent;
  if (type === "inlineStr") return textOf(cell.getElementsByTagNameNS("*", "is")[0] || cell);
  if (raw === undefined) return null;
  if (type === "s") return shared[Number(raw)] ?? "";
  if (type === "b") return raw === "1" ? "true" : "false";
  if (type === "e") return null;
  if (type === "str" || type === "d") return raw;
  const number = Number(raw);
  if (Number.isFinite(number) && dateStyles.has(Number(cell.getAttribute("s") || 0))) return serialToDate(number, date1904);
  return raw;
}

function serialToDate(serial, date1904) {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const date = new Date(epoch + Math.round(serial * 86400000));
  const iso = date.toISOString();
  return Number.isInteger(serial) ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
}

function toCsv(rows) {
  const width = Math.max(...rows.map((row) => row.length));
  const escape = (value) => {
    if (value === undefined || value === null) return "";
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => Array.from({ length: width }, (_, index) => escape(row[index])).join(",")).join("\n");
}
