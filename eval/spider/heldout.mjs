/* The held-out Spider questions: every eligible question that is not in the tuning sample.
 *
 *   python eval/spider/prepare.py path/to/spider_data.zip 800 2026 sample-all.json
 *   node eval/spider/heldout.mjs sample-all.json sample-300.json sample-heldout.json
 *
 * sample-all.json holds all 800 eligible questions. The tuning sample (sample-300.json, which
 * contains the 100 of sample.json) is the one looked at while changing prompts and rules; the
 * held-out questions are run once per frozen configuration (eval/PROTOCOL.md). */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const data = join(dirname(fileURLToPath(import.meta.url)), ".data");
const [allName, tuningName, outName] = process.argv.slice(2);
if (!allName || !tuningName || !outName) {
  console.error("usage: node eval/spider/heldout.mjs <all.json> <tuning.json> <out.json>");
  process.exit(1);
}
const all = JSON.parse(readFileSync(join(data, allName), "utf8"));
const tuning = JSON.parse(readFileSync(join(data, tuningName), "utf8"));
if (all.questions.length !== all.eligible) {
  console.error(`${allName} holds ${all.questions.length} of ${all.eligible} eligible questions; draw them all`);
  process.exit(1);
}
const seen = new Set(tuning.questions.map((item) => item.id));
const questions = all.questions.filter((item) => !seen.has(item.id));
writeFileSync(
  join(data, outName),
  JSON.stringify({ ...all, held_out_from: tuningName, questions }, null, 1),
);
console.log(`${questions.length} held-out questions (${all.eligible} eligible, ${seen.size} in ${tuningName}), ${questions.filter((item) => /\bjoin\b/i.test(item.gold)).length} with a join`);
