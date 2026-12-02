// `chompyy state --json` must carry every key the Mac app decodes without `?` (mac/Sources/Chompyy/Models.swift).
// A missing key makes Swift's JSONDecoder throw, and the app shows nothing. This test reads the Swift models
// themselves, so a new required field in Swift without the CLI emitting it fails here too.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appState } from '../src/appstate.js';
import { addCard, type BoardData } from '../src/board.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { saveDream } from '../src/dream.js';
import { appendJsonl } from '../src/home.js';
import type { Snapshot } from '../src/quota.js';
import { saveStore, signalsPath, type Preference } from '../src/taste.js';
import { NOW, nowSec, useTempHome } from './helpers.js';

const MODELS = join(import.meta.dirname, '../../mac/Sources/Chompyy/Models.swift');

interface Field { name: string; type: string; optional: boolean }
/** Structs by qualified name ("DreamState.Last"), each with its stored `let` fields. */
type Structs = Map<string, Field[]>;

/** The `let` fields of every struct in a Swift file, nested structs included. Computed `var`s are skipped. */
function parseStructs(src: string): Structs {
  const structs: Structs = new Map();
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  // Open scopes: a struct's body, or any other block (func, computed var, switch).
  const stack: { struct: string | null }[] = [];
  let pending: string | null = null; // a struct name waiting for its `{`
  const token = /\bstruct\s+(\w+)|\blet\s+`?(\w+)`?\s*:\s*([^;{}\n=]+)|\{|\}/g;
  for (const m of code.matchAll(token)) {
    if (m[1]) {
      const parent = [...stack].reverse().find((s) => s.struct)?.struct;
      pending = parent ? `${parent}.${m[1]}` : m[1];
    } else if (m[2]) {
      const top = stack[stack.length - 1];
      if (!top?.struct) continue; // a local `let` inside a function or computed property
      const type = (m[3] ?? '').trim();
      structs.get(top.struct)!.push({ name: m[2], type: type.replace(/\?$/, ''), optional: type.endsWith('?') });
    } else if (m[0] === '{') {
      stack.push({ struct: pending });
      if (pending) structs.set(pending, []);
      pending = null;
    } else {
      stack.pop();
    }
  }
  return structs;
}

/** A type name as seen from inside `scope`: its own nested types first, then outward, then top level. */
function resolve(structs: Structs, scope: string, type: string): string | null {
  const parts = scope.split('.');
  for (let i = parts.length; i >= 0; i--) {
    const name = [...parts.slice(0, i), type].join('.');
    if (structs.has(name)) return name;
  }
  return null;
}

/** Every non-optional key the struct needs that `value` lacks (or has as null), as paths like "gate.ok". */
function missingKeys(structs: Structs, struct: string, value: unknown, path = ''): string[] {
  const fields = structs.get(struct);
  if (!fields) throw new Error(`No struct ${struct} in Models.swift`);
  const obj = (value ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  for (const f of fields) {
    const at = path ? `${path}.${f.name}` : f.name;
    const v = obj[f.name];
    if (v === undefined || v === null) {
      if (!f.optional) out.push(at);
      continue;
    }
    const array = /^\[(.+)\]$/.exec(f.type);
    const inner = resolve(structs, struct, array?.[1] ?? f.type);
    if (!inner) continue; // String, Int, Double, Bool, [String]
    if (array) (v as unknown[]).forEach((x, i) => out.push(...missingKeys(structs, inner, x, `${at}[${i}]`)));
    else out.push(...missingKeys(structs, inner, v, at));
  }
  return out;
}

/** A home with one of everything the app lists, so nested structs get checked, not just the top level. */
function seedHome(): { board: BoardData; snap: Snapshot } {
  const at = NOW.toISOString();
  appendJsonl(signalsPath(), { at, card: '1', title: 'Add a test', kind: 'rating', rating: 3, reason: 'too long', toFive: ['shorter'] });
  const pref = (id: string, status: Preference['status']): Preference => ({
    id, scope: 'everywhere', text: 'Keep it short', noticed: 'You asked for shorter output', status,
    evidence: ['s1'], stated: true, createdAt: at, updatedAt: at, ...(status === 'active' ? { validFrom: at } : {}),
  });
  saveStore({ nextId: 3, prefs: [pref('p1', 'ready'), pref('p2', 'active')] });
  saveDream({
    ticked: [], unticked: [], readThrough: {}, scannedAt: at,
    workspaces: [{ path: '/repo', kind: 'repo', sessions: 3, lastAt: at, ticked: true }],
    last: { at, sessions: 3, chunks: 1, readTokens: 1000, found: 2, dropped: 0, signals: 1 },
  });

  const board: BoardData = { nextId: 1, cards: [] };
  const card = addCard(board, 'Add a test', '/repo', NOW, 'done');
  card.blueprint = '## Goal\nA test';
  card.outcome = 'kept';
  card.rating = { score: 3, reason: 'too long', toFive: ['shorter'], at };
  card.answers = [{ at, text: 'yes' }];
  card.run = {
    status: 'ok', startedAt: at, finishedAt: at, durationMs: 1000, exitCode: 0, workdir: '/nonexistent/chompyy-run',
    summary: 'Added it', checks: { result: 'passed', why: 'npm test' },
    verified: { result: 'passed', why: 'npm test', command: 'npm test', at },
    tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, thinking: 0, costUsd: 0.01, turns: 1, models: [] },
  };
  // 5h window under the minimum (a reason); no weekly window (a note).
  const snap: Snapshot = { capturedAt: at, source: 'statusline', fiveHour: { usedPct: 95, resetsAt: nowSec + 3600 } };
  return { board, snap };
}

describe('chompyy state --json matches the Mac app models', () => {
  useTempHome();
  const structs = parseStructs(readFileSync(MODELS, 'utf8'));
  const state = () => {
    const { board, snap } = seedHome();
    return JSON.parse(JSON.stringify(appState(board, snap, DEFAULT_CONFIG, NOW)));
  };

  it('reads the required fields from Models.swift', () => {
    const required = (s: string) => structs.get(s)?.filter((f) => !f.optional).map((f) => f.name);
    expect(required('Gate')).toEqual(['ok', 'reasons', 'notes']);
    expect(required('AppState')).toEqual(['generatedAt', 'quota', 'gate', 'cards']);
    expect(required('DreamState.Workspace')).toEqual(['path', 'kind', 'sessions', 'lastAt', 'ticked']);
    expect(required('TasteItem.Receipt')).toEqual(['at', 'said']);
    expect(required('Outbox.PR')).toEqual(['number', 'url']);
  });

  it('fills every list, so nested keys are checked too', () => {
    const s = state();
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0].run).toBeTruthy();
    expect(s.dream.workspaces).toHaveLength(1);
    expect(s.taste.waiting).toHaveLength(1);
    expect(s.taste.learned).toHaveLength(1);
    expect(s.taste.waiting[0].receipts).toHaveLength(1);
    expect(s.gate.reasons.length).toBeGreaterThan(0);
    expect(s.gate.notes.length).toBeGreaterThan(0);
  });

  it('has every non-optional key the app decodes', () => {
    expect(missingKeys(structs, 'AppState', state())).toEqual([]);
  });

  it('reports a required key when it is missing', () => {
    const s = state();
    delete s.gate.ok;
    delete s.taste.waiting[0].receipts[0].said;
    s.cards[0].files = null;
    expect(missingKeys(structs, 'AppState', s)).toEqual(['gate.ok', 'cards[0].files', 'taste.waiting[0].receipts[0].said']);
  });
});
