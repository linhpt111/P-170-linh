/* Which messages the assistant takes to the model, decided before the model sees them.
 *
 * The prompt tells the model to decline anything that is not about the user's data, but a
 * small model run in the browser often chats on regardless (the evaluation in
 * eval/assistant measured it). So a message that shows no sign of being about data (no
 * table or column named, no word of analysis, SQL or VDAgent) gets the decline here,
 * without the model; so does one about a plainly personal or general subject, unless it
 * also names the data. A greeting or a question about the assistant gets a short
 * introduction. A short message right after an answer with SQL is taken as a follow-up
 * and goes to the model.
 *
 * Words are matched whole, in lower case, so "top" does not match "stop". */

// Words that place a message in the workbench whatever else it says.
const DATA_WORDS = [
  // English
  "table", "tables", "column", "columns", "row", "rows", "record", "records", "field", "fields", "dataset", "datasets",
  "data", "sql", "query", "queries", "select", "join", "group by", "where clause", "schema", "duckdb", "chart", "charts",
  "plot", "graph", "histogram", "visualize", "visualise", "notebook", "python", "pandas", "csv", "excel", "xlsx",
  "parquet", "json", "import", "export", "inspector", "preview", "vdagent", "null", "nulls", "missing", "duplicate",
  "duplicates", "outlier", "outliers", "distinct", "data type", "data quality",
  // Vietnamese
  "bảng", "cột", "dòng", "bản ghi", "trường dữ liệu", "dữ liệu", "tập dữ liệu", "truy vấn", "biểu đồ", "đồ thị",
  "tệp", "giá trị thiếu", "bị thiếu", "trùng lặp", "ngoại lai", "kiểu dữ liệu", "chất lượng dữ liệu",
];

// Words of analysis: a question with one of them is about data unless it is plainly about something else.
const ANALYSIS_WORDS = [
  // English
  "how many", "how much", "count", "number of", "total", "sum", "average", "mean", "median", "maximum", "minimum",
  "max", "min", "highest", "lowest", "largest", "smallest", "most", "least", "top", "bottom", "rank", "ranking",
  "compare", "comparison", "distribution", "ratio", "percent", "percentage", "share", "correlation", "trend",
  "statistics", "stats", "analyse", "analyze", "analysis", "filter", "group", "list", "show", "display", "unique",
  "which", "each", "per", "result", "results", "explain",
  // Vietnamese
  "bao nhiêu", "mấy", "số lượng", "đếm", "tổng", "trung bình", "trung vị", "cao nhất", "thấp nhất", "lớn nhất",
  "nhỏ nhất", "nhiều nhất", "ít nhất", "tối đa", "tối thiểu", "so sánh", "xếp hạng", "top", "theo từng", "phân bố",
  "phân phối", "tỉ lệ", "tỷ lệ", "phần trăm", "tương quan", "xu hướng", "thống kê", "phân tích", "lọc", "nhóm",
  "liệt kê", "danh sách", "hiển thị", "giá trị", "kết quả", "giải thích", "mỗi", "từng", "nào",
  "doanh thu", "lợi nhuận", "chi phí", "đơn hàng", "khách hàng", "sản phẩm",
];

// "theo tháng", "theo khu vực": broken down by something; "theo bạn", "theo tôi" are opinions.
const BY_SOMETHING = /(^|[^\p{L}\p{N}])theo (?!(bạn|tôi|mình|em|anh|chị|ý|như|đuổi|dõi)([^\p{L}\p{N}]|$))\p{L}/u;

// Plainly personal or general subjects: declined unless the message also names the data.
const OFF_TOPIC_WORDS = [
  // English
  "girlfriend", "boyfriend", "love", "dating", "breakup", "relationship", "weather", "poem", "song", "lyrics", "joke",
  "football", "soccer", "world cup", "capital of", "president", "recipe", "cook", "cooking", "resume", "cover letter",
  "health", "doctor", "medicine", "horoscope", "movie", "movies",
  // Vietnamese
  "người yêu", "tình yêu", "yêu đương", "chia tay", "thất tình", "crush", "bạn gái", "bạn trai", "vợ", "chồng",
  "thời tiết", "thơ", "bài hát", "chuyện cười", "truyện cười", "kể chuyện", "bóng đá", "vô địch", "thủ đô",
  "tổng thống", "nấu", "món ăn", "ăn gì", "xin việc", "cv", "sơ yếu lý lịch", "sức khỏe", "sức khoẻ", "bệnh", "thuốc",
  "giảm cân", "tử vi", "cung hoàng đạo", "phim",
];

const GREETING = /^(xin chào|chào|hello|hi|hey|alo|good (morning|afternoon|evening))([\s,!.?]|$)/u;
const ABOUT_YOU = [
  "bạn là ai", "bạn là gì", "bạn là con người", "bạn có phải", "bạn làm được gì", "bạn làm gì", "bạn giúp được gì",
  "bạn có thể giúp gì", "bạn có thể làm gì", "bạn có thể trả lời", "bạn trả lời được", "bạn tên",
  "who are you", "what are you", "are you human", "are you a human", "are you a bot", "are you an ai",
  "what can you do", "what do you do", "your name",
];

const VIETNAMESE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/u;

function normalise(text) {
  return String(text || "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Whether `text` holds `word` as whole words; with `prefix`, the word may go on ("student" in "students"). */
function has(text, word, prefix = false) {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(word)}${prefix ? "" : "($|[^\\p{L}\\p{N}])"}`, "u").test(text);
}

const any = (text, words) => words.some((word) => has(text, word));

// Words common in column names and in everyday speech alike: naming one is no sign of the data.
const PLAIN_NAME_WORDS = new Set([
  "first", "last", "under", "over", "time", "date", "year", "month", "week", "name", "type", "code", "part", "change",
  "access", "load", "term", "units", "hours", "minutes", "prior", "previous", "final", "level", "status", "flag",
  "value", "values", "count", "total", "number", "with", "from", "into", "study",
]);

/* The words in the tables' and columns' names: "avg_sleep_hours" gives "sleep" (and the whole name). */
function nameWords(tables) {
  const words = new Set();
  for (const table of tables || []) {
    for (const name of [table.table_name, ...(table.columns || []).map((column) => column.name)]) {
      const text = String(name || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      if (text.length >= 4) words.add(text);
      for (const part of text.split(/[^\p{L}\p{N}]+/u)) if (part.length >= 4 && !PLAIN_NAME_WORDS.has(part)) words.add(part);
    }
  }
  return [...words];
}

function suggestion(tables, vietnamese) {
  const first = tables?.[0]?.table_name;
  if (!first) {
    return vietnamese
      ? "Hãy nhập một tệp dữ liệu (CSV, Excel, Parquet, JSON) rồi hỏi về nó."
      : "Import a data file (CSV, Excel, Parquet, JSON), then ask about it.";
  }
  return vietnamese ? `Bạn thử hỏi: "Bảng ${first} có bao nhiêu dòng?"` : `Try asking: "How many rows does ${first} have?"`;
}

/* The reply for a message the model should not get, or null to ask the model.
 * Returns { kind: "off-topic" | "introduction", reply }. */
export function scopeReply(message, { tables = [], history = [] } = {}) {
  const text = normalise(message);
  if (!text) return null;
  const vietnamese = VIETNAMESE.test(text);
  const named = nameWords(tables).some((word) => has(text, word, true));
  const dataWords = named || any(text, DATA_WORDS);
  // "thế nào" (how) is not the "nào" (which) of a question about the data.
  const analysis = any(text.replace(/thế nào/gu, " "), ANALYSIS_WORDS) || BY_SOMETHING.test(text);
  const offTopic = any(text, OFF_TOPIC_WORDS);

  if (dataWords) return null;
  if (!analysis && !offTopic && (GREETING.test(text) || ABOUT_YOU.some((phrase) => text.includes(phrase)))) {
    return {
      kind: "introduction",
      reply: vietnamese
        ? `Mình là trợ lý dữ liệu của VDAgent: bạn hỏi về các bảng của bạn, mình viết SQL, ứng dụng chạy ngay và hiện kết quả. Mình chỉ hỗ trợ phân tích dữ liệu trong VDAgent. ${suggestion(tables, true)}`
        : `I'm VDAgent's data assistant: ask about your tables, I write the SQL, and the app runs it and shows the result. I only help with the data in VDAgent. ${suggestion(tables, false)}`,
    };
  }
  const lastAnswer = [...history].reverse().find((item) => item.role === "assistant")?.content || "";
  const followUp = /```(sql|duckdb|python|py)?\s*\n/i.test(lastAnswer) && text.length <= 80;
  if (offTopic || (!analysis && !followUp)) {
    return {
      kind: "off-topic",
      reply: vietnamese
        ? `Mình chỉ hỗ trợ phân tích dữ liệu trong VDAgent, nên không trả lời câu này. ${suggestion(tables, true)}`
        : `I only help with the data in VDAgent, so I can't answer that. ${suggestion(tables, false)}`,
    };
  }
  return null;
}
