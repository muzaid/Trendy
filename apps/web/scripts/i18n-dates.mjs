/**
 * One-off codemod: dates and numbers formatted with a hard-coded "en" in consumer components use the interface
 * language instead (useFormatLocale() in client components, await getFormatLocale() in server components).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require("typescript");
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const FILES = process.argv.slice(2);
const METHODS = new Set(["toLocaleDateString", "toLocaleString", "toLocaleTimeString"]);
const CTORS = new Set(["NumberFormat", "DateTimeFormat", "RelativeTimeFormat"]);

function componentOf(node) {
  let n = node.parent;
  while (n) {
    if (ts.isFunctionDeclaration(n) && (n.name ? /^[A-Z]/.test(n.name.text) : true)) return n;
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name) && /^[A-Z]/.test(n.parent.name.text)) return n;
    n = n.parent;
  }
  return null;
}
for (const rel of FILES) {
  const p = path.join(ROOT, rel);
  const text = fs.readFileSync(p, "utf8");
  const client = /^\s*["']use client["']/.test(text);
  const sf = ts.createSourceFile(p, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const need = new Set();
  const visit = (node) => {
    let arg = null;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && METHODS.has(node.expression.name.text)) arg = node.arguments[0];
    if (ts.isNewExpression(node) && ts.isPropertyAccessExpression(node.expression) && CTORS.has(node.expression.name.text)) arg = node.arguments?.[0];
    if (arg && ts.isStringLiteral(arg) && arg.text === "en") {
      const fn = componentOf(node);
      if (fn && fn.body && ts.isBlock(fn.body) && (client || ts.isFunctionDeclaration(fn) || fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword))) {
        edits.push({ start: arg.getStart(sf), end: arg.end, text: "loc" });
        need.add(fn);
      } else console.log(`${rel}: kept "en" (not inside a component) at line ${sf.getLineAndCharacterOfPosition(arg.getStart(sf)).line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  for (const fn of need) {
    if (/\bconst loc = /.test(fn.body.getText(sf))) continue;
    edits.push({ start: fn.body.getStart(sf) + 1, end: fn.body.getStart(sf) + 1, text: client ? "\n  const loc = useFormatLocale();" : "\n  const loc = await getFormatLocale();" });
    const isAsync = fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
    if (!client && !isAsync) {
      const t = fn.getText(sf);
      const off = t.startsWith("export default ") ? 15 : t.startsWith("export ") ? 7 : 0;
      edits.push({ start: fn.getStart(sf) + off, end: fn.getStart(sf) + off, text: "async " });
    }
  }
  if (!edits.length) continue;
  edits.sort((a, b) => b.start - a.start);
  let out = text;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  const imp = client ? `import { useFormatLocale } from "@/components/i18n/provider";` : `import { getFormatLocale } from "@/lib/i18n/server";`;
  if (!out.includes(imp)) {
    const lines = out.split("\n");
    let last = -1;
    for (let i = 0; i < lines.length; i++) if (/^import\s/.test(lines[i])) { last = i; while (!/;\s*$/.test(lines[last])) last++; }
    lines.splice(last + 1, 0, imp);
    out = lines.join("\n");
  }
  fs.writeFileSync(p, out);
  console.log(`${rel}: ${edits.length} edits`);
}
