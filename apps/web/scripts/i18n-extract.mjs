/**
 * One-off codemod: make the consumer app's visible English text translatable.
 *
 *  - JSX text            → <Tr>{"…"}</Tr>   (a tiny client component; works under server and client components)
 *  - {x.label} children  → <Tr>{x.label}</Tr> (labels from local constant lists)
 *  - placeholder / aria-label / title / alt / label / hint attributes and toast messages
 *      → tr("…") where a translator is available: useTr() in client components, await getTr() in server components.
 *
 * English stays the key (gettext style), so anything without a translation renders exactly as before.
 * Writes every phrase it touched to lib/i18n/phrases/source.json for translators.
 *
 * Usage: node scripts/i18n-extract.mjs [--dry]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require("typescript");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const DRY = process.argv.includes("--dry");

// ── which files ──
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!["node_modules", ".next"].includes(e.name)) walk(p, out); }
    else if (/\.(tsx|ts)$/.test(e.name)) out.push(p);
  }
  return out;
}
const ALL = [...walk(path.join(ROOT, "app")), ...walk(path.join(ROOT, "components")), ...walk(path.join(ROOT, "lib"))];
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, "/");
// The brand wordmark (components/brand) is never translated.
const IN_SCOPE = (r) => !r.startsWith("components/brand/") &&
  r.endsWith(".tsx") &&
  // Business Studio is translated too; the staff-only admin area stays in English.
  (r.startsWith("app/(consumer)/") || r.startsWith("app/(auth)/") || r.startsWith("app/studio/") || ["app/page.tsx", "app/not-found.tsx", "app/error.tsx"].includes(r) ||
    (r.startsWith("components/") && !r.startsWith("components/admin/") && !r.startsWith("components/i18n/"))) &&
  !/opengraph-image|icon\.tsx|apple-icon/.test(r);

// ── client/server classification via the import graph ──
const src = new Map(ALL.map((p) => [p, fs.readFileSync(p, "utf8")]));
const isClientDirective = (s) => /^\s*(["'])use client\1/.test(s);
function resolveImport(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.tsx`, `${base}.ts`, path.join(base, "index.tsx"), path.join(base, "index.ts")]) if (src.has(c)) return c;
  return null;
}
const importers = new Map(); // file → set of files importing it
for (const [p, s] of src) {
  for (const m of s.matchAll(/(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/g)) {
    const r = resolveImport(p, m[1]);
    if (r) { if (!importers.has(r)) importers.set(r, new Set()); importers.get(r).add(p); }
  }
}
// A file runs on the client if it has the directive, or is imported (transitively) by a client file.
const clientReach = new Set();
const queue = [...src.keys()].filter((p) => isClientDirective(src.get(p)));
const deps = new Map();
for (const [p, s] of src) deps.set(p, [...s.matchAll(/(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/g)].map((m) => resolveImport(p, m[1])).filter(Boolean));
while (queue.length) { const f = queue.pop(); if (clientReach.has(f)) continue; clientReach.add(f); for (const d of deps.get(f) ?? []) queue.push(d); }
// A file reached from a server file (not through a client boundary) also renders on the server.
const serverReach = new Set();
const sq = [...src.keys()].filter((p) => /[\\/](page|layout|not-found|error|template)\.tsx$/.test(p) && !isClientDirective(src.get(p)));
while (sq.length) { const f = sq.pop(); if (serverReach.has(f) || isClientDirective(src.get(f))) continue; serverReach.add(f); for (const d of deps.get(f) ?? []) sq.push(d); }

function mode(p) {
  const s = src.get(p);
  if (isClientDirective(s)) return "client";
  if (clientReach.has(p) && serverReach.has(p)) return "shared"; // JSX text only
  if (clientReach.has(p)) return "client-implicit";
  return "server";
}

// ── helpers ──
const ATTRS = new Set(["placeholder", "aria-label", "title", "alt", "label", "hint", "aria-description"]);
const SELF_TRANSLATED = new Set(["title", "description", "eyebrow", "what", "link", "body"]);
const hasWords = (s) => /[A-Za-z]{2,}/.test(s) && !/^[a-z0-9_.-]+$/.test(s) && !/^https?:|^\/|^#|^@/.test(s.trim());
const ENT = { "&apos;": "'", "&quot;": '"', "&amp;": "&", "&lt;": "<", "&gt;": ">", "&nbsp;": " ", "&ldquo;": "“", "&rdquo;": "”", "&lsquo;": "‘", "&rsquo;": "’", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…", "&middot;": "·", "&times;": "×", "&rarr;": "→" };
const decode = (s) => s.replace(/&[a-z]+;|&#(\d+);/g, (m, n) => (n ? String.fromCharCode(Number(n)) : ENT[m] ?? m));
const lit = (s) => JSON.stringify(s);
const SKIP_PARENTS = new Set(["code", "pre", "style", "script", "kbd", "Tr", "LocalTime", "time"]);

const phrases = new Set();
const report = [];

/** String literals with words at the leaves of a conditional / logical expression (not inside calls or JSX). */
function literalLeaves(e) {
  if (ts.isParenthesizedExpression(e)) return literalLeaves(e.expression);
  if ((ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) && /[A-Za-z]{2,}/.test(e.text) && !/^https?:|^\/|^#|^@/.test(e.text.trim())) return [e.text];
  if (ts.isConditionalExpression(e)) return [...literalLeaves(e.whenTrue), ...literalLeaves(e.whenFalse)];
  if (ts.isBinaryExpression(e) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind)) return [...literalLeaves(e.left), ...literalLeaves(e.right)];
  return [];
}

function componentOf(node) {
  // The nearest enclosing function that is a React component (capitalised name, or the file's default export).
  let n = node.parent;
  while (n) {
    if (ts.isFunctionDeclaration(n) && (n.name ? /^[A-Z]/.test(n.name.text) : true)) return n;
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name) && /^[A-Z]/.test(n.parent.name.text)) return n;
    n = n.parent;
  }
  return null;
}
const isAsync = (fn) => !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);

function transform(p) {
  const r = rel(p);
  const m = mode(p);
  const text = src.get(p);
  const sf = ts.createSourceFile(p, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const needTr = new Set(); // component functions that need `tr`
  let usesTrComponent = false;
  const fnMode = m === "client" || m === "client-implicit" ? "hook" : m === "server" ? "await" : null;

  const canUseFn = (node) => {
    if (!fnMode) return null;
    const fn = componentOf(node);
    if (!fn || !fn.body) return null;
    if (fnMode === "await" && !isAsync(fn) && !ts.isFunctionDeclaration(fn)) return null; // only make declared functions async
    return fn;
  };

  function visit(node) {
    // Already translatable from an earlier run: keep the phrases in the catalog.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "tr" && node.arguments[0]) for (const l of literalLeaves(node.arguments[0])) phrases.add(l);
    if (ts.isJsxExpression(node) && node.expression && ts.isJsxElement(node.parent) && node.parent.openingElement.tagName.getText(sf) === "Tr") for (const l of literalLeaves(node.expression)) phrases.add(l);
    // JSX text
    if (ts.isJsxText(node)) {
      const raw = node.getFullText(sf);
      const parent = node.parent;
      const tag = ts.isJsxElement(parent) ? parent.openingElement.tagName.getText(sf) : null;
      if (tag && SKIP_PARENTS.has(tag)) return;
      const core = decode(raw).replace(/\s+/g, " ").trim();
      if (tag === "option") {
        // <option> children must stay plain text, so they need the tr() function rather than <Tr>.
        const fn = canUseFn(node);
        if (core && hasWords(core) && fn) { edits.push({ start: node.pos, end: node.end, text: `{tr(${lit(core)})}` }); needTr.add(fn); phrases.add(core); }
        return;
      }
      if (core && /[A-Za-z]{2,}/.test(core)) {
        const lead = /^\s*/.exec(raw)[0];
        const trail = /\s*$/.exec(raw)[0];
        const keepLead = lead && !lead.includes("\n") ? "{\" \"}" : "";
        const keepTrail = trail && !trail.includes("\n") ? "{\" \"}" : "";
        edits.push({ start: node.pos, end: node.end, text: `${keepLead}<Tr>{${lit(core)}}</Tr>${keepTrail}` });
        phrases.add(core);
        usesTrComponent = true;
      }
      return;
    }
    // {x.label} / {LABELS[x]} children
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      const e = node.expression;
      const isLabel = (ts.isPropertyAccessExpression(e) && /^(label|title)$/.test(e.name.text) && ts.isIdentifier(e.expression) && e.expression.text.length <= 3) ||
        (ts.isElementAccessExpression(e) && ts.isIdentifier(e.expression) && /LABEL|_TEXT|NAMES/.test(e.expression.text));
      if (isLabel) {
        edits.push({ start: node.getStart(sf), end: node.end, text: `<Tr>{String(${e.getText(sf)} ?? "")}</Tr>` });
        usesTrComponent = true;
        return;
      }
    }
    // {cond ? "A" : "B"} / {x ?? "Fallback"} / {ok && "Text"} children: translate at render time.
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      const tag = ts.isJsxElement(node.parent) ? node.parent.openingElement.tagName.getText(sf) : null;
      const e = node.expression;
      const leaves = literalLeaves(e);
      if (!(tag && (SKIP_PARENTS.has(tag) || tag === "option")) && leaves.length && (ts.isConditionalExpression(e) || ts.isBinaryExpression(e) || ts.isParenthesizedExpression(e))) {
        for (const l of leaves) phrases.add(l);
        edits.push({ start: node.getStart(sf), end: node.end, text: `<Tr>${node.getText(sf)}</Tr>` });
        usesTrComponent = true;
        return;
      }
    }
    // attribute={cond ? "A" : "B"}
    if (ts.isJsxAttribute(node) && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression && ATTRS.has(node.name.getText(sf))) {
      const e = node.initializer.expression;
      if ((ts.isConditionalExpression(e) || ts.isBinaryExpression(e)) && literalLeaves(e).length) {
        const fn = canUseFn(node);
        if (fn) {
          for (const l of literalLeaves(e)) phrases.add(l);
          edits.push({ start: e.getStart(sf), end: e.end, text: `tr(${e.getText(sf)})` });
          needTr.add(fn);
          return;
        }
      }
    }
    // gate.require("…") and similar prompts
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "require" && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0]) && hasWords(node.arguments[0].text)) {
      const fn = canUseFn(node);
      if (fn) { const v = node.arguments[0].text; edits.push({ start: node.arguments[0].getStart(sf), end: node.arguments[0].end, text: `tr(${lit(v)})` }); needTr.add(fn); phrases.add(v); }
    }
    // Props that shared components translate themselves (PageHeader, Panel, Alert, EmptyState…): collect only.
    if (ts.isJsxAttribute(node) && node.initializer && SELF_TRANSLATED.has(node.name.getText(sf))) {
      if (ts.isStringLiteral(node.initializer) && hasWords(node.initializer.text)) phrases.add(node.initializer.text);
      else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) for (const l of literalLeaves(node.initializer.expression)) phrases.add(l);
    }
    // attributes
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) {
      const name = node.name.getText(sf);
      const v = node.initializer.text;
      if (ATTRS.has(name) && hasWords(v)) {
        const fn = canUseFn(node);
        if (fn) { edits.push({ start: node.initializer.getStart(sf), end: node.initializer.end, text: `{tr(${lit(v)})}` }); needTr.add(fn); phrases.add(v); }
        else report.push(`${r}: kept attribute ${name}=${lit(v).slice(0, 60)}`);
      }
    }
    // toast("kind", "message")
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "toast" && node.arguments.length >= 2 && ts.isStringLiteral(node.arguments[1])) {
      const v = node.arguments[1].text;
      const fn = canUseFn(node);
      if (fn && hasWords(v)) { edits.push({ start: node.arguments[1].getStart(sf), end: node.arguments[1].end, text: `tr(${lit(v)})` }); needTr.add(fn); phrases.add(v); }
    }
    // Labels in local constant lists: collect for translators (rendered via <Tr>{x.label}</Tr>).
    if (ts.isPropertyAssignment(node) && /^(label|title|help|description|body|meta|prize|rank)$/.test(node.name.getText(sf)) && ts.isStringLiteral(node.initializer) && hasWords(node.initializer.text)) phrases.add(node.initializer.text);
    // Labels in tuple lists like [["upcoming", "Upcoming"], …] or [Icon, "Title", "Status"]: collect capitalised text.
    if (ts.isArrayLiteralExpression(node) && node.elements.length >= 2 && node.elements.length <= 4) {
      for (const el of node.elements) {
        if (!ts.isStringLiteral(el)) continue;
        const v = el.text.trim();
        if (/^[A-Z][^]*[a-z]/.test(v) && hasWords(v) && !/^[\w-]+:|^\/|https?:|\b[a-z]+-[a-z0-9]+\b.*\b[a-z]+-[a-z0-9]+\b/.test(v)) phrases.add(el.text);
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /LABEL|_TEXT|NAMES/.test(node.name.text) && node.initializer) {
      const obj = ts.isAsExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (ts.isObjectLiteralExpression(obj)) for (const pr of obj.properties) if (ts.isPropertyAssignment(pr) && ts.isStringLiteral(pr.initializer) && hasWords(pr.initializer.text)) phrases.add(pr.initializer.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  // Insert the translator at the top of each component that needs it.
  for (const fn of needTr) {
    if (/const tr = /.test(fn.body.getText(sf))) continue; // already has one
    const decl = fnMode === "hook" ? "const tr = useTr();" : "const tr = await getTr();";
    if (ts.isBlock(fn.body)) {
      edits.push({ start: fn.body.getStart(sf) + 1, end: fn.body.getStart(sf) + 1, text: `\n  ${decl}` });
    } else {
      edits.push({ start: fn.body.getStart(sf), end: fn.body.getStart(sf), text: `{ ${decl} return (` });
      edits.push({ start: fn.body.end, end: fn.body.end, text: "); }" });
    }
    if (fnMode === "await" && !isAsync(fn)) {
      const kw = ts.isFunctionDeclaration(fn) ? fn.getStart(sf) + (fn.getText(sf).startsWith("export default ") ? "export default ".length : fn.getText(sf).startsWith("export ") ? "export ".length : 0) : fn.getStart(sf);
      edits.push({ start: kw, end: kw, text: "async " });
    }
  }
  if (!edits.length) return false;

  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);

  // Imports
  const imports = [];
  const has = (name) => new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\}`).test(text);
  if (usesTrComponent && !has("Tr")) imports.push(`import { Tr } from "@/components/i18n/tr";`);
  if (needTr.size && fnMode === "hook" && !has("useTr")) imports.push(`import { useTr } from "@/components/i18n/provider";`);
  if (needTr.size && fnMode === "await" && !has("getTr")) imports.push(`import { getTr } from "@/lib/i18n/server";`);
  const lines = out.split("\n");
  let lastImport = -1;
  for (let i = 0; i < lines.length; i++) if (/^import\s/.test(lines[i]) || (lastImport >= 0 && /^\s+[\w{},\s]*$/.test(lines[i]) && !/;\s*$/.test(lines[lastImport]))) lastImport = i;
  // find end of the last (possibly multi-line) import statement
  let end = lastImport;
  while (end >= 0 && end < lines.length && !/;\s*$/.test(lines[end])) end++;
  lines.splice(end + 1, 0, ...imports);
  out = lines.join("\n");
  // Safety net: never leave a component with two translator declarations.
  out = out.replace(/(\n[ \t]*const tr = (?:useTr\(\)|await getTr\(\));)((?:\n[ \t]*(?:const|await) [^\n]*;)*?)\n[ \t]*const tr = (?:useTr\(\)|await getTr\(\));/g, "$1$2");
  if (!DRY) fs.writeFileSync(p, out);
  return true;
}

let changed = 0;
for (const p of ALL) if (IN_SCOPE(rel(p)) && transform(p)) changed++;
// User-facing labels and explanations defined in the shared domain package (shown via <Tr>).
const DOMAIN_DIR = path.resolve(ROOT, "../../packages/domain/src");
const DOMAIN_PROP = /\b(label|help|title|description|verifies|doesntVerify|doesNotVerify|note|explanation|summary)\s*:\s*"((?:[^"\\]|\\.)*)"/g;
for (const f of fs.readdirSync(DOMAIN_DIR).filter((n) => n.endsWith(".ts"))) {
  for (const m of fs.readFileSync(path.join(DOMAIN_DIR, f), "utf8").matchAll(DOMAIN_PROP)) if (/[A-Za-z]{2,}/.test(m[2])) phrases.add(JSON.parse(`"${m[2]}"`));
}
// Phrases that reach the screen from data or shared label maps (category names, statuses) — see extra.json.
for (const p of JSON.parse(fs.readFileSync(path.join(ROOT, "lib/i18n/phrases/extra.json"), "utf8"))) phrases.add(p);
const list = [...phrases].sort((a, b) => a.localeCompare(b));
const outDir = path.join(ROOT, "lib/i18n/phrases");
fs.mkdirSync(outDir, { recursive: true });
if (!DRY) fs.writeFileSync(path.join(outDir, "source.json"), JSON.stringify(list, null, 1) + "\n");
console.log(`${changed} files changed, ${list.length} phrases${DRY ? " (dry run)" : ""}`);
if (report.length) console.log(report.join("\n"));
console.log("Next: add translations to lib/i18n/phrases/{ar,he}.json, then run node scripts/i18n-check.mjs");
