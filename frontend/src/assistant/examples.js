/* Dynamic few-shot: a few worked examples, a question and the SQL that answers it, picked for each
 * question from a pool written on other databases (public/examples/spider-train.json, built by
 * eval/spider/examples.py from Spider's training set).
 *
 * Questions are compared by their form, not their subject: in the question and in each example,
 * a word that is part of a table or column name of its own tables becomes <name>, a number
 * <number>, and a quoted or capitalised value <value>. "How many singers are older than 40?" and
 * "How many ships are heavier than 2000?" then read alike. The masked questions are compared by
 * TF-IDF over words and pairs of words (cosine similarity), all here in the browser: the question
 * goes nowhere, and the examples carry no data of the user's. */

const POOL_URL = `${import.meta.env?.BASE_URL || "/"}examples/spider-train.json`;
const ARTICLES = new Set(["a", "an", "the"]);
// Words that say what to compute even when a table or column is named after them.
const KEEP = new Set(["number", "count", "total", "average", "sum", "max", "min", "maximum", "minimum", "most", "least", "each", "all", "name", "names", "id"]);
/* Words that say which SQL to write (count, group, order, compare, negate). They are common, so
 * TF-IDF alone would weigh them little against a rare word of the subject; their weight, and that
 * of a pair of words holding one, is raised to what a word in 2% of the questions gets. */
const CUES = new Set(
  "how many much average mean total sum each every per most least more less than largest smallest highest lowest biggest oldest youngest maximum minimum max min not no never without both either distinct different unique order sorted descending ascending alphabetical top first last count number between before after above below over under all".split(" "),
);
// Below this similarity an example is no closer than chance (a question in another language, say).
const MIN_SIMILARITY = 0.2;

const stem = (word) =>
  word.length > 4 && word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;

/* The words of a table or column name: snake_case, camelCase and spaces split, lower case. */
export function nameWords(name) {
  return String(name)
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

export function schemaWords(tables) {
  const found = new Set();
  for (const table of tables) for (const name of [table.table_name, ...(table.columns || []).map((column) => column.name)]) for (const word of nameWords(name)) found.add(stem(word));
  return found;
}

/* The question's words with names, numbers and values masked. */
export function maskQuestion(question, words) {
  const text = String(question).replace(/"[^"]*"|'[^']*'|“[^”]*”|‘[^’]*’/g, " VALUEMARK ");
  const tokens = text.match(/\p{L}[\p{L}\p{N}]*|\p{N}+(?:[.,]\p{N}+)*/gu) || [];
  return tokens
    .map((token, index) => {
      if (token === "VALUEMARK") return "<value>";
      if (/^\p{N}/u.test(token)) return "<number>";
      const word = token.toLowerCase();
      if (ARTICLES.has(word)) return null;
      if (KEEP.has(word)) return word;
      if (words.has(stem(word)) || words.has(word)) return "<name>";
      // A capitalised word inside the sentence is most often a value ("from France").
      if (index > 0 && /^\p{Lu}/u.test(token) && word !== "i") return "<value>";
      return word;
    })
    .filter(Boolean);
}

function grams(tokens) {
  const out = [...tokens];
  for (let index = 1; index < tokens.length; index += 1) out.push(`${tokens[index - 1]} ${tokens[index]}`);
  return out;
}

function vector(terms, idf) {
  const counts = new Map();
  for (const term of terms) counts.set(term, (counts.get(term) || 0) + 1);
  let norm = 0;
  for (const [term, count] of counts) {
    const weight = count * (idf.get(term) ?? idf.unseen);
    counts.set(term, weight);
    norm += weight * weight;
  }
  norm = Math.sqrt(norm) || 1;
  for (const [term, weight] of counts) counts.set(term, weight / norm);
  return counts;
}

let pool = null;

/* The pool, loaded once: each example with its masked question's TF-IDF vector. */
export function loadPool(url = POOL_URL) {
  if (!pool) {
    pool = fetch(url)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`examples: ${response.status}`))))
      .then((data) => {
        const words = data.databases.map((db) => new Set(db.words.map(stem)));
        const terms = data.examples.map(([question, , db]) => grams(maskQuestion(question, words[db])));
        const df = new Map();
        for (const list of terms) for (const term of new Set(list)) df.set(term, (df.get(term) || 0) + 1);
        const idf = new Map([...df].map(([term, count]) => [term, Math.log((terms.length + 1) / (count + 1)) + 1]));
        idf.unseen = Math.log(terms.length + 1) + 1;
        const floor = Math.log((terms.length + 1) / (0.02 * terms.length + 1)) + 1;
        for (const [term, weight] of idf) if (weight < floor && term.split(" ").some((word) => CUES.has(word))) idf.set(term, floor);
        return {
          idf,
          examples: data.examples.map(([question, sql, db], index) => ({ question, sql, db: data.databases[db].id, vector: vector(terms[index], idf) })),
        };
      })
      .catch((error) => {
        pool = null; // tried again with the next question
        throw error;
      });
  }
  return pool;
}

const skeleton = (sql) => sql.toLowerCase().replace(/'(?:[^']|'')*'/g, "'v'").replace(/\b\d+(?:\.\d+)?\b/g, "0");

/* Up to `count` examples for a question on these tables, the closest first; [] when the pool is
 * missing or nothing is close enough. Two examples with the same SQL but for its values are one. */
export async function examplesFor(question, tables, count = 3) {
  if (count <= 0) return [];
  let loaded;
  try {
    loaded = await loadPool();
  } catch {
    return [];
  }
  const query = vector(grams(maskQuestion(question, schemaWords(tables))), loaded.idf);
  const scored = [];
  for (const example of loaded.examples) {
    let score = 0;
    for (const [term, weight] of query) score += weight * (example.vector.get(term) || 0);
    if (score >= MIN_SIMILARITY) scored.push({ example, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const chosen = [];
  const seen = new Set();
  for (const { example, score } of scored) {
    const form = skeleton(example.sql);
    if (seen.has(form)) continue;
    seen.add(form);
    chosen.push({ question: example.question, sql: example.sql, db: example.db, score: Math.round(score * 1000) / 1000 });
    if (chosen.length === count) break;
  }
  return chosen;
}
