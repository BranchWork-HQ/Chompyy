// What the Mac app reads (`chompyy state --json`) and the card actions it needs beyond the CLI's.
// The app holds no logic of its own: it shows this JSON and calls chompyy commands.
import { routinesView } from './routines.js';
import { daytimeState } from './daytime.js';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { clashOf } from './refresh.js';
import { join } from 'node:path';
import { getCard, titleFrom, type BoardData, type Card } from './board.js';
import type { Config } from './config.js';
import { budgetGate } from './gate.js';
import { appendJsonl, homePath, readJson, writeJson } from './home.js';
import { keychainAsk, loadLiveState } from './livequota.js';
import { loadSnapshot, windowView, type Snapshot } from './quota.js';
import { loadSamples, pacing } from './pacing.js';
import { changedFiles } from './review.js';
import { loadColdStart } from './coldstart.js';
import { blueprintHash } from './picture.js';
import { costRange, readRuns, type CostRange, type RunRecord } from './costs.js';
import { cachedWorkspaces, loadDream, type Workspace } from './dream.js';
import { learning, type Learning } from './learning.js';
import { describeSignal, loadStore, nextQuestion, readSignals, receipts, type Preference, type Signal } from './taste.js';
import { agentInstalled, awayRunning, loadTriggerState } from './triggers.js';
import { nextBedtime, nightcap, roomTonight, typicalCardPct } from './nightcap.js';
import { punchcard } from './punchcard.js';
import { loadLedger } from './usage.js';
import { demonOffer } from './demon.js';
import { planFor, type PlannedPermission } from './permissions.js';
import { loadProfile, preflightHosts } from './preflight.js';
import { gitRoot } from './workspace.js';
import { writeBlueprintFile } from './blueprint.js';
import { outboxes } from './send.js';
import { exe } from './exe.js';
import { warmCaches, type WarmCache } from './nudge.js';
import { codexInstalled, loadCodexState } from './codexquota.js';
import { limitsState } from './agentlimits.js';
import { parseQuestions, type Question } from './questions.js';

export interface CardView extends Card {
  files: string[];
  /** Full QUESTIONS.md from the run, if any. */
  questionsText: string | null;
  /** QUESTIONS.md read into questions; those with an "Options:" list show as a pick list in the app. */
  questions: Question[];
  /** The picture was drawn from an older blueprint. */
  pictureStale: boolean;
  /** Expected cost from similar past runs, for cards that haven't run. */
  costRange: CostRange | null;
  /** What its run may need beyond the box, to tick when approving (research/away-readiness.md, step 3). */
  permissionPlan: PlannedPermission[];
  /** For cards waiting for review: the branch Keep merges into. */
  folderBranch: string | null;
  /** For cards waiting for review: the files that would clash with main if kept now (refresh.ts fixes it). */
  clashFiles: string[];
  /** A fingerprint of everything above: the app redraws a card's tile when it changes. */
  rev: string;
}

export function cardView(card: Card, runs: RunRecord[] = readRuns()): CardView {
  const qPath = card.run ? join(card.run.workdir, 'QUESTIONS.md') : '';
  const questionsText = qPath && existsSync(qPath) ? readFileSync(qPath, 'utf8') : null;
  const view: Omit<CardView, 'rev'> = {
    ...card,
    files: card.run ? changedFiles(card) : [],
    questionsText,
    questions: questionsText ? parseQuestions(questionsText) : [],
    pictureStale: Boolean(card.picture && card.picture.blueprintHash !== blueprintHash(card.blueprint)),
    costRange: card.run ? null : costRange(card, runs),
    folderBranch: card.column === 'review' && card.run?.branch ? (card.run.base?.branch || currentBranch(card.cwd)) : null,
    clashFiles: card.column === 'review' ? clashOf(card)?.files ?? [] : [],
    permissionPlan: ['later', 'suggested', 'approved'].includes(card.column) ? permissionPlanFor(card) : [],
  };
  // Not updatedAt: a finished picture, a failed blueprint and other background changes don't bump it, so a
  // tile compared by updatedAt kept saying "Drawing…" after the picture was done (#60).
  return { ...view, rev: createHash('sha1').update(JSON.stringify(view)).digest('hex').slice(0, 12) };
}

/** The card's permission plan: earlier runs' blocks in its repo, preflight's network needs, the blueprint's Needs. */
function permissionPlanFor(card: Card): PlannedPermission[] {
  try {
    const root = gitRoot(card.cwd);
    const profile = root ? loadProfile(root) : null;
    return planFor(card.blueprint ?? undefined, profile?.needs ?? [], preflightHosts(profile));
  } catch {
    return planFor(card.blueprint ?? undefined, []);
  }
}

/** The branch a folder is on (what Keep merges into), or null. */
export function currentBranch(cwd: string): string | null {
  try {
    return execFileSync(exe('git'), ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

export function appState(board: BoardData, snap: Snapshot | null, config: Config, now: Date) {
  const live = loadLiveState();
  const runs = readRuns();
  const pace = pacing(snap, loadSamples(), now, config.bedtime);
  const approved = board.cards.filter((c) => c.column === 'approved').length;
  return {
    generatedAt: now.toISOString(),
    quota: {
      source: snap?.source ?? 'statusline',
      capturedAt: snap?.capturedAt ?? null,
      plan: live.plan ?? null,
      note: live.note ?? null,
      askKeychain: keychainAsk(config),
      fiveHour: windowView(snap?.fiveHour, now),
      sevenDay: windowView(snap?.sevenDay, now),
      pacing: pace,
    },
    gate: budgetGate(snap, config, now),
    cards: board.cards.map((c) => cardView(c, runs)),
    /** Kept cards only on this Mac, per landing branch: the Done column's Send button. */
    outbox: outboxes(board.cards),
    routines: routinesView(board),
    coldStart: coldStartState(),
    tasteQuestion: tasteQuestion(),
    taste: tasteState(),
    dream: dreamState(config, now),
    pictures: config.pictures,
    /** Conversations whose cache is still warm, soonest to expire first: the cookie steams while there are any. */
    caches: safeWarmCaches(now),
    triggers: { installed: agentInstalled(), lastHour: config.lastHourTrigger, bedtime: config.bedtime, ...loadTriggerState() },
    /** The evening nightcap: offer to run approved cards at bedtime, or say what runs tonight. */
    nightcap: nightcapNow(board, config, now),
    /** Demon mode: eat what's left of the window before it resets. `auto` = the last-hour trigger runs it alone. */
    demon: {
      offer: demonOffer(windowView(snap?.fiveHour, now), pace.fiveHourForecast, approved, awayRunning() !== null),
      auto: config.lastHourTrigger && agentInstalled(),
    },
    /** Other agents' limits beside Claude's: the app's provider switch. Only agents found on this Mac. */
    providers: providersState(config, now),
  };
}

/** Codex: whether it's here, whether you allowed the quota read, and its windows from the last check. */
export function providersState(config: Pick<Config, 'codexQuota' | 'agentLimits'>, now: Date) {
  const limits = limitsState(config.agentLimits ?? {});
  if (!codexInstalled()) return { limits };
  const s = loadCodexState();
  return {
    limits,
    codex: {
      allowed: config.codexQuota,
      connection: s.connection ?? null,
      plan: s.plan ?? null,
      note: s.note ?? null,
      capturedAt: s.capturedAt ?? null,
      fiveHour: windowView(s.fiveHour, now),
      sevenDay: windowView(s.sevenDay, now),
      usage: s.usage ?? null,
    },
  };
}

export function nightcapNow(board: BoardData, config: Config, now: Date) {
  const cap = nightcapPhase(board, config, now);
  if (!cap || (cap.phase !== 'offer' && cap.phase !== 'armed')) return cap;
  try {
    // The 5-hour window as it will be at bedtime: what's left then, or a fresh 100% once it has reset.
    const at = new Date(now.getTime() + nextBedtime(now, cap.bedtime, config.bedtimeWindowMin).inMin * 60_000);
    const five = windowView(loadSnapshot()?.fiveHour, at);
    const left = five.known ? five.leftPct : five.reason === 'stale' ? 100 : null;
    const room = roomTonight(cap.cards, typicalCardPct(readRuns()), left, config.min5hLeftPct);
    return room ? { ...cap, room } : cap;
  } catch {
    return cap;
  }
}

function nightcapPhase(board: BoardData, config: Config, now: Date) {
  return nightcap({
    now,
    bedtime: config.bedtime,
    bedtimeWindowMin: config.bedtimeWindowMin,
    triggersOn: agentInstalled(),
    approved: board.cards.filter((c) => c.column === 'approved').length,
    fired: loadTriggerState().fired,
    awayBusy: awayRunning() !== null,
    quietFrom: () => {
      try {
        return punchcard(loadLedger().rows, now).quiet?.from ?? null;
      } catch {
        return null;
      }
    },
  });
}

function safeWarmCaches(now: Date): WarmCache[] {
  try {
    return warmCaches(now.getTime());
  } catch {
    return [];
  }
}

/** The nightly read for the app: on or off, the workspaces with their ticks, and how last night went. */
function dreamState(config: Config, now: Date) {
  let workspaces: Workspace[] = [];
  try {
    workspaces = cachedWorkspaces(now);
  } catch {}
  const s = loadDream();
  return { on: config.dream, model: config.dreamModel, workspaces, last: s.last ?? null };
}

/** The one taste question waiting, with its receipts, for the app to show as a one-tap card. */
export function tasteQuestion(): (Pick<Preference, 'id' | 'text' | 'noticed' | 'scope'> & { evidence: string }) | null {
  const signals = readSignals();
  const p = nextQuestion(loadStore(), signals);
  if (!p) return null;
  const byId = new Map(signals.map((s) => [s.id, s]));
  return { id: p.id, text: p.text, noticed: p.noticed, scope: p.scope, evidence: receipts(p.evidence.map((e) => byId.get(e)!).filter(Boolean)) };
}

/** One rule as the app shows it: the rule, what Chompyy noticed, and every receipt in your own words. */
export interface TasteItem {
  id: string;
  text: string;
  noticed: string;
  scope: string;
  /** Short: "rated #3, #4 · undid #7". */
  evidence: string;
  /** Each piece of evidence, quoting what you did or said. */
  receipts: { at: string; card: string | null; title: string | null; said: string }[];
  since?: string;
}

/**
 * For "What Chompyy heard from you": the rules waiting for your yes (strongest evidence first) and the ones in
 * force. The app shows the waiting count as a badge on the button.
 */
export function tasteState(now = new Date()): { waiting: TasteItem[]; learned: TasteItem[]; daytime: boolean; learning: Learning } {
  const signals = readSignals();
  const byId = new Map(signals.map((s) => [s.id, s]));
  const store = loadStore();
  const item = (p: Preference): TasteItem => {
    const ev = p.evidence.map((e) => byId.get(e)).filter((s): s is Signal => Boolean(s));
    return {
      id: p.id, text: p.text, noticed: p.noticed, scope: p.scope, evidence: receipts(ev),
      receipts: ev.map((s) => ({ at: s.at, card: s.card ?? null, title: s.title ?? null, said: describeSignal(s, 600) })),
      ...(p.validFrom ? { since: p.validFrom } : {}),
    };
  };
  const waiting: Preference[] = [];
  for (let q = nextQuestion(store, signals), rest = { ...store, prefs: [...store.prefs] }; q; q = nextQuestion(rest, signals)) {
    waiting.push(q);
    rest.prefs = rest.prefs.filter((p) => p.id !== q!.id);
  }
  return {
    waiting: waiting.map(item),
    learned: store.prefs.filter((p) => p.status === 'active').map(item),
    daytime: daytimeState().on,
    learning: learning(store, signals, loadDream().readThrough ?? {}, waiting.length, now),
  };
}

/** Whether the app should offer the cold start: never run, proposals waiting, or done. */
export function coldStartState(): { status: 'never' | 'proposed' | 'done'; waiting: number } {
  const cs = loadColdStart();
  if (!cs) return { status: 'never', waiting: 0 };
  const waiting = [...cs.taste, ...cs.cards].filter((p) => p.status === 'proposed').length;
  return { status: waiting ? 'proposed' : 'done', waiting };
}

/** Replace a card's blueprint with your edit. Edits are the strongest taste signal, so the change is logged. */
export function editBlueprint(board: BoardData, id: string, text: string, now: Date): Card {
  const card = getCard(board, id);
  if (card.column === 'running') throw new Error(`Card #${card.id} is running; edit it after the run.`);
  const next = text.trim();
  if (!next) throw new Error('The blueprint is empty.');
  const before = card.blueprint;
  if (before?.trim() === next) return card;
  card.blueprint = next;
  delete card.blueprintError;
  delete card.blueprintWaiting;
  delete card.blueprintWaitUntil;
  writeBlueprintFile(card, next);
  card.updatedAt = now.toISOString();
  appendJsonl(homePath('signals.jsonl'), { at: card.updatedAt, card: card.id, title: card.title, kind: 'blueprint-edit', before, after: next });
  return card;
}

/** Replace a parked card's idea (and the title made from it). Only cards still in `later`: once approved, the blueprint is the contract. */
export function editIdea(board: BoardData, id: string, text: string, now: Date): Card {
  const card = getCard(board, id);
  if (card.column !== 'later') throw new Error(`Card #${card.id} is in ${card.column}; only cards in later can have their idea edited.`);
  const next = text.trim();
  if (!next) throw new Error('The idea is empty.');
  if (card.idea === next) return card;
  card.idea = next;
  card.title = titleFrom(next);
  card.updatedAt = now.toISOString();
  return card;
}

/** Answer the run's questions: the card goes back to approved and the next run gets your answers. */
export function answerCard(board: BoardData, id: string, text: string, now: Date): Card {
  const card = getCard(board, id);
  if (card.column !== 'review') throw new Error(`Card #${card.id} is in ${card.column}; only cards waiting for review can be answered.`);
  const answer = text.trim();
  if (!answer) throw new Error('The answer is empty.');
  const at = now.toISOString();
  card.answers = [...(card.answers ?? []), { at, text: answer }];
  card.column = 'approved';
  card.approvedAt = at;
  card.updatedAt = at;
  appendJsonl(homePath('signals.jsonl'), { at, card: card.id, title: card.title, kind: 'answer', text: answer });
  return card;
}

/** Remember how to start this CLI, so the Mac app can run it without your shell's PATH (nvm etc.). */
export function recordCliLocation(): void {
  const path = homePath('cli.json');
  const want = { node: process.execPath, script: process.argv[1] };
  const have = readJson<{ node?: string; script?: string; live?: boolean }>(path, {});
  // The live copy (live.ts) owns cli.json once set: running a CLI from a work folder must not take the app over.
  if (have.live && have.script && existsSync(have.script)) return;
  if (have.node !== want.node || have.script !== want.script) writeJson(path, want);
}
