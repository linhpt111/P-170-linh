import { t } from "../i18n/index.js";

const count = (value) => Number(value || 0).toLocaleString("en-US");

/* How the rows of a table imported from a database were chosen, when they are
 * not the whole source table: { short, note }, or null. The Inspector profiles
 * what was imported, so it says so rather than speak for the whole source. */
export function sampleNote(dataset) {
  const meta = dataset?.source_meta || {};
  if (meta.sample === "random" && meta.total_rows > dataset.row_count) {
    return {
      short: t("random sample of {total}", { total: count(meta.total_rows) }),
      note: t("A random sample of {rows} of the {total} rows in the source table. Import it again with a higher row limit to profile every row.", {
        rows: count(dataset.row_count),
        total: count(meta.total_rows),
      }),
    };
  }
  if (meta.sample === "first" && meta.row_limit && dataset.row_count >= meta.row_limit) {
    return {
      short: t("first rows only"),
      note: t("The first {rows} rows of the source table, whose size could not be counted; it may have more.", { rows: count(dataset.row_count) }),
    };
  }
  return null;
}
