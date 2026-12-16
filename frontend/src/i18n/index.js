/* English and Vietnamese. Strings are written in English in the code and
 * looked up by that text, so a missing translation shows the English. */

import { VI } from "./vi.js";

const LANGUAGES = { en: null, vi: VI };
let current = "en";

export const LANGUAGE_NAMES = { en: "English", vi: "Tiếng Việt" };

export function setLanguage(code) {
  current = code in LANGUAGES ? code : "en";
  if (typeof document !== "undefined") document.documentElement.lang = current;
}

/* The text in the current language. `{name}` placeholders are filled from `values`. */
export function t(text, values) {
  const table = LANGUAGES[current];
  let out = (table && typeof text === "string" && table[text]) || text;
  if (values && typeof out === "string") out = out.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
  return out;
}
