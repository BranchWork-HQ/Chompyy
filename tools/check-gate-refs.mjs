#!/usr/bin/env node
// 檢查 docs/*.md 裡的 `cli/src/gate.ts:行號` 引用：該行是否仍含有同一列引號裡的文字。
// 用法：node tools/check-gate-refs.mjs [docs 資料夾]
// 只用 Node 內建模組。全部通過結束碼 0；有飄移結束碼 1。
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = process.argv[2] ?? join(root, 'docs');
const gatePath = join(root, 'cli/src/gate.ts');
const gateLines = readFileSync(gatePath, 'utf8').split('\n').map((l) => l.replace(/\\'/g, "'"));

// 佔位符：N、M、<Model>、以及文件寫死但程式用變數的數字（例如 10%、90%）。
const PLACEHOLDER = /\bN\b|\bM\b|<[^>]+>|\d+(?=%)/g;
const REF = /`cli\/src\/gate\.ts:(\d+)`/;
const CODE_SPAN = /`((?:\\`|[^`])+)`/g;

// 把文件文字切成不含佔位符的片段；程式行必須依序含有每個片段。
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
    // 同一列的第一個程式碼片段（不是引用本身）就是預期文字。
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
  console.error(`在 ${docsDir} 沒找到任何 gate.ts 行號引用。`);
  process.exit(1);
}
if (drifts.length === 0) {
  console.log(`全部 ${total} 個 gate.ts 行號引用都通過。`);
  process.exit(0);
}

console.log(`${total} 個引用中有 ${drifts.length} 個行號飄移：`);
for (const d of drifts) {
  console.log(`\n文件位置：${d.where}（引用 gate.ts:${d.lineNo}）`);
  console.log(`  預期文字：${d.expected}`);
  console.log(`  實際內容：${d.actual || '（該行不存在或是空行）'}`);
  console.log(d.found.length ? `  新行號：gate.ts:${d.found.join('、')}` : '  新行號：gate.ts 裡找不到這段文字');
}
process.exit(1);
