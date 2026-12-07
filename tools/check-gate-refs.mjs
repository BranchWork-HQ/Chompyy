#!/usr/bin/env node
// Checks the `cli/src/gate.ts:N` references in docs/*.md: does that line still hold the text quoted on the same row?
// Usage: node tools/check-gate-refs.mjs [docs folder]
// Node built-ins only. Exits 0 when all pass, 1 when any drifted.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = process.argv[2] ?? join(root, 'docs');
const gatePath = join(root, 'cli/src/gate.ts');
const gateLines = readFileSync(gatePath, 'utf8').split('\n').map((l) => l.replace(/\\'/g, "'"));

// Placeholders: N, M, <Model>, and numbers the doc spells out but the code takes from a variable (10%, 90%).
const PLACEHOLDER = /\bN\b|\bM\b|<[^>]+>|\d+(?=%)/g;
const REF = /`cli\/src\/gate\.ts:(\d+)`/;
const CODE_SPAN = /`((?:\\`|[^`])+)`/g;

// Split the doc text into the pieces between placeholders; the code line must hold each piece, in order.
function fragments(text) {
  return text.split(PLACEHOLDER).filter((f) => f.length > 0);
}
function lineMatches(line, frags) {
  let at = 0;
  for (const f of frags) {
    const i = line.indexOf(f, at);
    if (i < 0) return false;
    at = i + f.length;
  }
  return true;
}

const files = readdirSync(docsDir).filter((f) => f.endsWith('.md')).sort();
let total = 0;
const drifts = [];

for (const file of files) {
  const path = join(docsDir, file);
  readFileSync(path, 'utf8').split('\n').forEach((row, idx) => {
    const ref = row.match(REF);
    if (!ref) return;
    // The first code span on the row (other than the reference itself) is the expected text.
    const quoted = [...row.matchAll(CODE_SPAN)].map((m) => m[1]).find((s) => !REF.test('`' + s + '`'));
    if (!quoted) return;
    total += 1;
    const lineNo = Number(ref[1]);
    const expected = quoted.replace(/\\`/g, '`');
    const frags = fragments(expected);
    const actual = gateLines[lineNo - 1] ?? '';
    if (lineMatches(actual, frags)) return;
    const found = gateLines.flatMap((l, i) => (lineMatches(l, frags) ? [i + 1] : []));
    const rel = relative(process.cwd(), path);
    drifts.push({ where: `${rel.startsWith('..') ? path : rel}:${idx + 1}`, lineNo, expected, actual: actual.trim(), found });
  });
}

if (total === 0) {
  console.error(`No gate.ts line references found in ${docsDir}.`);
  process.exit(1);
}
if (drifts.length === 0) {
  console.log(`All ${total} gate.ts line references point at their text.`);
  process.exit(0);
}

console.log(`${drifts.length} of ${total} references drifted:`);
for (const d of drifts) {
  console.log(`\n${d.where} (says gate.ts:${d.lineNo})`);
  console.log(`  expected: ${d.expected}`);
  console.log(`  found:    ${d.actual || '(no such line, or it is empty)'}`);
  console.log(d.found.length ? `  now at:   gate.ts:${d.found.join(', ')}` : '  now at:   not found in gate.ts');
}
process.exit(1);
