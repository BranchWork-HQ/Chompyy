// Every relative link and #anchor in the repo's Markdown files points at something real. Offline: web links
// (http, https, mailto, any scheme) are skipped, and so are links inside fenced code and `inline code`.
// Anchors follow GitHub's heading slugs: lowercase, punctuation dropped, spaces to hyphens, repeats get -1, -2.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const BROKEN_FIXTURE = join(HERE, 'fixtures/md-links-broken');

/** Folders never walked: dependencies, vendored copies (not ours to fix), git, build output. */
const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git', 'dist']);

export function markdownFiles(root: string, skip: string[] = []): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !skip.includes(path)) walk(path);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(path);
      }
    }
  };
  walk(root);
  return out.sort();
}

/** Lines outside fenced code blocks, with inline code blanked out, keeping 1-based line numbers. */
function proseLines(text: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let fence: string | null = null;
  text.split('\n').forEach((raw, i) => {
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (fence) {
      if (open && open[1]![0] === fence[0] && open[1]!.length >= fence.length && raw.trim() === open[1]) fence = null;
      return;
    }
    if (open) {
      fence = open[1]!;
      return;
    }
    out.push({ line: i + 1, text: raw.replace(/(`+)[^`]*?\1/g, (m) => ' '.repeat(m.length)) });
  });
  return out;
}

/** GitHub's heading slug: drop markup, lowercase, keep letters/numbers/spaces/hyphens/underscores, spaces to hyphens. */
export function slugify(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // [text](url) → text
    .replace(/<[^>]+>/g, '') // html tags
    .replace(/`/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

const anchorCache = new Map<string, Set<string>>();

/** Every anchor a file offers: heading slugs (with GitHub's -1, -2 for repeats) and html id/name attributes. */
export function anchorsOf(file: string): Set<string> {
  const cached = anchorCache.get(file);
  if (cached) return cached;
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  for (const { text } of proseLines(readFileSync(file, 'utf8'))) {
    const h = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(text);
    if (h) {
      const base = slugify(h[1]!);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      anchors.add(n === 0 ? base : `${base}-${n}`);
    }
    for (const m of text.matchAll(/<[a-z]+[^>]*\s(?:id|name)=["']([^"']+)["']/gi)) anchors.add(m[1]!);
  }
  anchorCache.set(file, anchors);
  return anchors;
}

/** Link targets on one line: [text](target "title"), ![alt](target), [ref]: target, href="…" and src="…". */
function targetsIn(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+["'(][^)]*)?\)/g)) out.push(m[1]!.replace(/^<|>$/g, ''));
  const ref = /^\s{0,3}\[[^\]]+\]:\s*(<[^>]*>|\S+)/.exec(line);
  if (ref) out.push(ref[1]!.replace(/^<|>$/g, ''));
  for (const m of line.matchAll(/\s(?:href|src)=["']([^"']+)["']/gi)) out.push(m[1]!);
  return out;
}

export interface Broken {
  file: string;
  line: number;
  target: string;
  why: 'missing file' | 'missing anchor';
}

/** Check every Markdown file under root. Relative links resolve from the linking file; /paths from repoRoot. */
export function checkLinks(root: string, opts: { repoRoot?: string; skip?: string[] } = {}): Broken[] {
  const repoRoot = opts.repoRoot ?? root;
  const broken: Broken[] = [];
  for (const file of markdownFiles(root, opts.skip)) {
    for (const { line, text } of proseLines(readFileSync(file, 'utf8'))) {
      for (const target of targetsIn(text)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) continue; // http:, mailto:, any scheme
        const hash = target.indexOf('#');
        const pathPart = hash === -1 ? target : target.slice(0, hash);
        const anchor = hash === -1 ? '' : target.slice(hash + 1);
        let path: string;
        try {
          path = decodeURIComponent(pathPart.split('?')[0]!);
        } catch {
          path = pathPart;
        }
        const dest = path === '' ? file : path.startsWith('/') ? join(repoRoot, path) : resolve(dirname(file), path);
        if (!existsSync(dest)) {
          broken.push({ file, line, target, why: 'missing file' });
          continue;
        }
        if (anchor && dest.endsWith('.md') && statSync(dest).isFile()) {
          let want = anchor;
          try {
            want = decodeURIComponent(anchor);
          } catch {}
          if (!anchorsOf(dest).has(want) && !anchorsOf(dest).has(want.toLowerCase())) {
            broken.push({ file, line, target, why: 'missing anchor' });
          }
        }
      }
    }
  }
  return broken;
}

const report = (root: string, list: Broken[]) =>
  list.map((b) => `${relative(root, b.file)}:${b.line} → ${b.target} (${b.why})`);

describe('markdown links', () => {
  it('every relative link and anchor in the repo resolves', () => {
    const broken = checkLinks(REPO, { skip: [BROKEN_FIXTURE] });
    expect(report(REPO, broken)).toEqual([]);
  });

  it('walks the repo docs but not node_modules, vendor or the broken fixture', () => {
    const files = markdownFiles(REPO, [BROKEN_FIXTURE]).map((f) => relative(REPO, f));
    expect(files).toContain('cli/STYLE.md');
    expect(files.some((f) => f.split('/').some((p) => p === 'node_modules' || p === 'vendor'))).toBe(false);
    expect(files.some((f) => f.startsWith('cli/test/fixtures/md-links-broken'))).toBe(false);
  });

  it('fails on the broken fixture: one bad file link, one bad anchor', () => {
    const lines = report(BROKEN_FIXTURE, checkLinks(BROKEN_FIXTURE));
    expect(lines).toEqual([
      'README.md:5 → ./no-such-file.md (missing file)',
      'README.md:7 → other.md#no-such-heading (missing anchor)',
    ]);
  });

  it('slugs headings the way GitHub does', () => {
    expect(slugify('How it works')).toBe('how-it-works');
    expect(slugify('`chompyy detect` — what it finds!')).toBe('chompyy-detect--what-it-finds');
    expect(slugify('Step 1: [Install](https://x.dev) it')).toBe('step-1-install-it');
  });
});
