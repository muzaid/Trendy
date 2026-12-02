/**
 * Report interface phrases (lib/i18n/phrases/source.json, written by i18n-extract.mjs) that have no Arabic,
 * Hebrew or Urdu translation yet. Translations live in lib/i18n/phrases/{ar,he,ur}.json, keyed by the English text.
 * Usage: node scripts/i18n-check.mjs   (exit code 1 when something is missing)
 */
import fs from "node:fs";
import path from "node:path";
const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../lib/i18n/phrases");
const source = JSON.parse(fs.readFileSync(path.join(dir, "source.json"), "utf8"));
let missing = 0;
for (const lang of ["ar", "he", "ur"]) {
  const dict = JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), "utf8"));
  const gaps = source.filter((s) => !dict[s]);
  missing += gaps.length;
  console.log(`${lang}: ${source.length - gaps.length}/${source.length} translated${gaps.length ? `\n  missing: ${gaps.map((g) => JSON.stringify(g)).join("\n  missing: ")}` : ""}`);
}
process.exit(missing ? 1 : 0);
