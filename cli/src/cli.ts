#!/usr/bin/env node
// chompyy: park ideas, blueprint them, run approved cards while you're away.
import { execFileSync, spawn } from 'node:child_process';
import { backfillTokens, median } from './tokenstore.js';
import { compact, formatTokens, totalTokens } from './tokens.js';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { away, cacheEnv, runCard, type AwayDeps } from './away.js';
import { formatPreflight, loadProfile, preflight, saveProfile } from './preflight.js';
import { verifyCard } from './verifycard.js';
import { parsePermission, recordNeeds } from './permissions.js';
import { draftBlueprint, draftFiveStarOptions, draftTitle, GENERIC_FIVE_STAR, isUsageLimit, writeBlueprintFile } from './blueprint.js';
import { addCard, attachImage, awayQueue, claimDrafts, COLUMNS, continueCard, cycleOf, dropCard, expireSuggested, formatBoard, formatCard, getCard, loadBoard, moveCard, noteDraftFailure, quotaWaitReason, recoverRunning, titleFrom, updateBoard, type Column } from './board.js';
import { loadConfig, setConfig } from './config.js';
import { formatDuration, parseDuration } from './duration.js';
import { budgetGate } from './gate.js';
import { chompyyHome, homePath } from './home.js';
import { loadSnapshot, saveSnapshot, statuslineSnapshot, statusLineText, statusText as baseStatusText, windowView, type Snapshot } from './quota.js';
import { loadSamples, pacing } from './pacing.js';
import { demonOffer } from './demon.js';
import { cardsSince, formatReport, lastReportAt, markReported, morningLine, rateCard, readTaste, tasteCountLine } from './report.js';
import { approvedText, changedFiles, diffCard, keepCard, overlaps, questionsOf, undoCard } from './review.js';
import { recipeOf } from './recipe.js';
import { CappedText, ClaudeRunner, claudeAvailable } from './runner.js';
import { branchOf, commitLeftovers, gitRoot, planWorkspace, prepareWorkspace } from './workspace.js';
import { answerCard, appState, cardView, currentBranch, editBlueprint, editIdea, nightcapNow, providersState, recordCliLocation, tasteState } from './appstate.js';
import { roomLine } from './nightcap.js';
import { changeSetting, settingsText, settingsView } from './settings.js';
import { codexInstalled, refreshCodexQuota } from './codexquota.js';
import { refreshAgents } from './agentusage.js';
import { stampCard } from './stamps.js';
import { nutritionLabel } from './label.js';
import { recap, recapMonth } from './recap.js';
import { menuFrom } from './menu.js';
import { limitsState, READERS, refreshLimits } from './agentlimits.js';
import { detect, detectFull, detectText, scan, type Finding } from './detect.js';
import { savingsView } from './savings.js';
import { punchcard } from './punchcard.js';
import { approvalsPrompt, approvalStats, approvalsText, decisions, featureStats, loadArchive } from './approvals.js';
import { allWindowEnds, archiveWindowEnds, premise, premiseText } from './premise.js';
import { keychainAllowed, loadLiveState, refreshLiveQuota } from './livequota.js';
import { recentProjects } from './projects.js';
import { cliVersion, installApp, installedVersion, isNewer } from './macapp.js';
import { checkForUpdate, installedWithNpm, updateLine } from './update.js';
import { buildDigest, historyRetention, scanHistory } from './history.js';
import { acceptColdStart, forgetColdStart, formatColdStart, loadColdStart, runColdStart } from './coldstart.js';
import { keepHistory } from './claudesettings.js';
import { blueprintHash, drawPicture } from './picture.js';
import { receipt, receiptText } from './receipt.js';
import { costRange, formatCostRange, hitRate, readRuns, tasteEffect, tasteEffectLine, trendLines } from './costs.js';
import {
  answerPreference, distill, distillDue, formatPrefs, formatQuestion, formatWhy, getPref, learnedCount, loadStore, nextQuestion,
  readSignals, recordOutcome, renderAgentsBlock, retirePreference, syncTasteFile, tasteChangesSince, tasteRulesForProject, type Answer,
} from './taste.js';
import { cachedWorkspaces, dream, dreamDue, formatDream, formatWorkspaces, projectsDir, readLogPath, setTicked } from './dream.js';
import { byKind, compactTokens, compare, formatExtras, formatUsage, loadLedger, periodDays, PERIODS, prCosts, usageView, type Period } from './usage.js';
import { formatTrace, traceSession } from './trace.js';
import { homedir } from 'node:os';
import { clashOf, refreshCard, refreshGate, refreshClashing, withRefreshLock, type RefreshDeps } from './refresh.js';
import { adviceFrom, adviseText, applyDue, approveAdvice, droppedKeys, fixForMe, runAdvise, SELF_LANES, undoAdvice } from './advice.js';
import { daytimeFile, daytimeState, setDaytime } from './daytime.js';
import { checkWorked, isNewCheck, measurable, newCheckDays, nudgeProofText, savedSoFar, shareText, workedText } from './didwork.js';
import { addSuggested, suggestTasks, suggestText } from './suggest.js';
import { coldWarningText, hookCommand, impact, loadNudges, nudgeInstalled, nudgeText, outcomes, runHook, setNudge, setProjectMode, takeGoingCold } from './nudge.js';
import { withKeepLock } from './keeplock.js';
import { outboxes, sendKept } from './send.js';
import { clashingPrs, updateClashingPrs, updatePr } from './updatepr.js';
import { planUnkeep, unkeep } from './unkeep.js';
import { cacheText, composeLine, setStatusline, statuslineInstalled, statusLineOutput, wrappedCommand } from './statusline.js';
import { formatLive, keepAffectsLive, liveOff, liveSet, liveUpdateLocked, loadLive, startLiveUpdate } from './live.js';
import { agentInstalled, awayRunning, bedtimeKey, decideTrigger, installAgent, loadTriggerState, markFired, noteTick, parseClock, schedulerName, takeAwayLock, uninstallAgent, unmarkFired } from './triggers.js';
import { exe } from './exe.js';
import { parseCadence, pauseRepeat, queueRoutines, routinesText, routinesView, setRepeat, stopRepeat } from './routines.js';
import { exportLog, logError } from './logs.js';
import { t } from './t.js';

const HELP = `chompyy: use the 5-hour window capacity that would reset unused

Quota
  chompyy statusline            Claude Code statusLine command: reads JSON on stdin, saves a snapshot, shows the cache timer
  chompyy statusline on|off     use it as Claude Code's status line (the one you had keeps running above it)
  chompyy status                % left, time to reset, pace, weekly used, staleness
  chompyy quota [--refresh]     read live quota from Anthropic now (uses Claude Code's saved login; sends no message)
  chompyy quota --allow-keychain | --no-keychain   allow (or stop) reading that login from the macOS Keychain
  chompyy detect [--days 30] [--all] [--json]   what wastes tokens in your setup and habits, ranked, on one screen (--all: evidence and every fix)
  chompyy advise [--json]       turn detect's findings into suggested cards to approve or drop: settings changes are
                                applied (backed up, undoable) once no Claude Code session is active; habits are tracked
  chompyy advise apply          apply approved settings advice now, if no session has been active for 10 minutes
  chompyy worked [--all] [--json]   did it work? measure each approved advice card against the check on its card
  chompyy worked --share        the same as a summary to paste (no project, skill or file names)
  chompyy suggest [repo] [--force]   a few tasks for a repo from its docs, issues and TODOs, as suggested cards
                                (one model call; waits for an active 5-hour window unless --force)
  chompyy nudge on|off          live suggestions while you work: stops the first message to a big conversation
                                whose cache expired, with the price and the cheaper ways (Claude Code hook)
  chompyy nudge strict|quiet|learn [dir]   in this project: always stop me, only a heads-up, or learn (default:
                                after 3 stops in a row you sent anyway, a heads-up instead)
  chompyy nudge                 on or off, and what the stops saved
  chompyy nudge due [--json]    conversations 45-60 min into a pause, about to go cold (each reported once; the app notifies; only while nudge is on)
  chompyy premise [--json]      how often a 5-hour window reset with capacity left while the week still had room
  chompyy eat-tokens            show leftover quota and cards you could choose to run (read-only)

Board
  chompyy later "<idea>"        park an idea in later (blueprint drafted in the background)
        --no-blueprint            don't draft one   --wait   draft it now, in the foreground
        --image <path>            attach a png or jpg picture to the card
  chompyy board [--column c]    cards by column (suggested later approved running review done)
  chompyy show <id>             one card: blueprint, last run, what the agent said
  chompyy blueprint <id>        (re)draft the blueprint with a cheap model  [--model haiku]
  chompyy picture <id>          (re)draw the card's picture: a diagram of what it will do (diagram-design skill)
  chompyy approve <id>          later → approved (needs a blueprint)
  chompyy edit-blueprint <id>   replace the blueprint with text from stdin
  chompyy edit-idea <id>        replace a later card's idea with text from stdin
  chompyy drop <id>             remove a card (kept in archive.jsonl)

Away
  chompyy away <1h|30m|1h30m>   run approved cards headless, one at a time, until the time is up
        --dry-run                 print the plan, start nothing
        --force                   skip the budget gate (the duration still holds)

Back
  chompyy report [--all]        what ran, and the one thing to do about each
  chompyy diff <id>             the change it made
  chompyy recipe <id> [--json]  a kept card as a recipe: files, steps, when it landed
  chompyy keep <id>             merge its branch into the branch it started from (and update the live app, if set)
  chompyy send [--json]         open one PR on GitHub per kept card GitHub's main doesn't have yet
  chompyy refresh [<id>]        bring cards in review up to date with main (Chompyy does this by itself after each Keep)
  chompyy undo <id>             throw it away (removes its branch; yours are untouched)
                                a kept card: takes it back off your branch, or opens a revert PR on GitHub
                                (--plan says which, changing nothing; --json for the app)
  chompyy answer <id>           answer the run's questions (stdin); the card goes back to approved
  chompyy redo <id>             throw this attempt away and run it again from your latest code
  chompyy repeat <id> daily|weekly|3d [--day sun]   a kept card runs again on that cadence, on unused quota
                                (pause | resume | stop; two Undos in a row pause it)
  chompyy routines [--json]     your repeating cards: next run, kept and undone so far, tokens per run
  chompyy continue <id> ["note"]   a done card did only part of the job: run another cycle that builds on it
                                (the next run is told what was done and, from the note, what is still missing)
  chompyy rate <id> <1-5> ["why"] [--to-five "change" ...]   rate a result; --to-five = what would have made it a 5
  chompyy five-star <id>        options for "what would have made it a 5?" (JSON)
  chompyy signals [--json]      everything Chompyy has recorded from you: ratings, edits, answers
  chompyy tokens [--json]       exact tokens and API-value cost of each run
  chompyy trends                last 7 days vs the 7 before: cost per card, keep rate, rating, blueprint edits; keep rate with taste vs without

Taste (learned from what you keep, undo, edit and rate)
  chompyy trace <id>            one conversation turn by turn: cost per turn, context size, what ate the tokens
  chompyy plan-price <usd|auto> what your plan costs a month, for "your plan did N× its price"
  chompyy usage [--period today|7d|30d|month]   tokens and API-value cost of every Claude Code conversation on this Mac
  chompyy dream                 the nightly read: learn how you like to work from your coding sessions
                                (--dry-run shows exactly what it would read; --since 3d to re-read)
  chompyy dream workspaces      the folders and apps it can read, ticked or not
  chompyy dream tick|untick <folder>   choose what it learns from (coding folders start ticked)
  chompyy taste                 show taste.md
  chompyy taste list            every preference: to ask, in taste.md, candidates, declined, retired
  chompyy taste why <id>        the cards, edits and quotes behind a preference
  chompyy taste yes|not-now|never <id>   answer a question (yes writes it to taste.md)
  chompyy taste retire <id>     stop using a preference (kept, with the reason)
  chompyy taste agents <project> <file>   copy Everywhere + <project> rules into a marked block in an AGENTS.md
  chompyy taste daytime on|off  your rules in every Claude Code session too (one import line in ~/.claude/CLAUDE.md)
  chompyy distill [--force]     read new signals and update preferences now (one model call; runs after away too)

Triggers (start away runs on their own; the budget gate still decides every card)
  chompyy triggers on|off       install or remove the macOS LaunchAgent that runs \`chompyy tick\` every 5 minutes
  chompyy triggers              what is set, and what the last tick decided
  chompyy limits [<agent> on|off]   limits for Gemini CLI, Copilot, Antigravity, Kimi Code, Grok Bot (off until you allow each)
  chompyy recap [--month 2026-11] [--json]   your month on one shareable card: tokens, busiest day, cards baked
  chompyy menu [--json]         every agent you used in 30 days as a café chalkboard: tokens and value, safe to share
  chompyy label [--json]        your week as Nutrition Facts: cached reads, cache writes, resent tokens, output; shareable
  chompyy approvals [--json]    which suggestions you approve, by kind; ranks new suggestions
  chompyy savings [--json]      where your tokens went, what's worth fixing, what your fixes saved
  chompyy stamps [--json]       your loyalty stamp card: one stamp per kept card, ten to a card; shareable
  chompyy agents [--json]       every other coding agent on this Mac (Cursor, Copilot, Gemini, …): tokens and value
  chompyy codex [on|off] [--json]   Codex's limits and tokens beside Claude's (on = read its login, never change it)
  chompyy nightcap [on [23:30]|skip|unskip]   tonight's bedtime run: turn it on, or skip tonight
  chompyy demon [on|off]        eat what's left of a window before it resets: run approved cards (on = every window)
  chompyy receipt [--json]      your week as a bake-sale receipt: cards baked, kept, burnt, tokens; safe to share
  chompyy bedtime <23:30|off>   run approved cards at bedtime (with the window that is left)
  chompyy settings [<key> <value>] [--json]   language, bedtime, overnight model, how much of the window to keep free
  chompyy last-hour <on|off>    run approved cards in the last hour before a 5-hour reset
  chompyy missed-reset <on|off> run approved cards on the first tick after a reset nothing used (default off)
  chompyy tick                  check the triggers once (what the LaunchAgent runs)

Get to know you (cold start)
  chompyy history [--digest]    what Chompyy would read from your Claude Code history (local; --digest = the exact text it would send)
  chompyy coldstart [--force]   read your history once and propose taste lines and suggested cards (one model call)
  chompyy coldstart show        the proposals    accept --taste t1,t2 --cards c1    forget
  chompyy keep-history <days>   keep Claude Code transcripts longer (cleanupPeriodDays; default 30)

App
  chompyy app                   install (or update) the Mac app in ~/Applications and open it
  chompyy live [set <repo>|update|off]   for Chompyy's own developers: the app runs from ~/.chompyy/live, which follows
                                main and rebuilds (CLI, and the app if its code changed) after every Keep on main
  chompyy version               this CLI's version
  chompyy logs [--json]         one text file for a bug report: recent errors, your setup, the ends of the logs
  chompyy projects [--json]     recent project folders (from Claude Code history and past cards)
  chompyy state --json          everything the Mac app shows, in one JSON (board, show, status also take --json)

State lives in ${chompyyHome()} (override with CHOMPYY_HOME).`;

/** `chompyy status` text with pacing: burn-rate history and your bedtime. */
function statusText(snap: Snapshot | null, now: Date): string {
  return baseStatusText(snap, now, { samples: loadSamples(), bedtime: loadConfig().bedtime });
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function need(value: string | undefined, usage: string): string {
  if (!value) throw new Error(`Usage: ${usage}`);
  return value;
}

async function blueprintCard(id: string, model?: string): Promise<string> {
  const config = loadConfig();
  const card = getCard(loadBoard(), id);
  try {
    const runner = new ClaudeRunner(config.claudeBin);
    const opts = {
      model: model ?? config.blueprintModel,
      // Run in the card's folder so the model can read the repo (read-only tools only).
      cwd: existsSync(card.cwd) ? card.cwd : chompyyHome(),
    };
    const text = await draftBlueprint(card, runner, opts);
    // Retitle only cards still named by the first words of the prompt: a title the model already wrote
    // (cold start, or an earlier draft) is kept, so redrafting a blueprint costs no extra call.
    const title = card.title === titleFrom(card.idea) ? await draftTitle(card, runner, opts) : card.title;
    updateBoard((b) => {
      const c = getCard(b, id);
      c.blueprint = text;
      c.title = title;
      delete c.blueprintError;
      delete c.blueprintWaiting;
      delete c.blueprintWaitUntil;
      delete c.draftingAt;
      writeBlueprintFile(c, text);
      c.updatedAt = new Date().toISOString();
    });
    if (config.pictures && windowActive(new Date())) await pictureCard(id).catch(() => {});
    return text;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateBoard((b) => noteDraftFailure(b, id, message, isUsageLimit(message), retryAfterLimit(new Date())));
    throw err;
  }
}

/** When to retry a draft that hit the usage limit: at the 5-hour reset if known, else in 30 minutes. */
function retryAfterLimit(now: Date): Date {
  const five = windowView(loadSnapshot()?.fiveHour, now);
  return five.known ? new Date(five.resetsAt * 1000) : new Date(now.getTime() + 30 * 60_000);
}

/** Draw (or redraw) a card's picture with the diagram-design skill. Errors are kept on the card. */
async function pictureCard(id: string, model?: string): Promise<string> {
  const config = loadConfig();
  const card = getCard(loadBoard(), id);
  updateBoard((b) => {
    getCard(b, id).drawingAt = new Date().toISOString();
  });
  try {
    const info = await drawPicture(card, new ClaudeRunner(config.claudeBin), { model: model ?? config.pictureModel, now: new Date() });
    updateBoard((b) => {
      const c = getCard(b, id);
      c.picture = info;
      delete c.pictureError;
      delete c.drawingAt;
    });
    return info.path;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateBoard((b) => {
      const c = getCard(b, id);
      c.pictureError = message;
      delete c.drawingAt;
    });
    throw err;
  }
}

/** The agent's whole final message from the run log (the board keeps only its first lines). */
function fullOutput(card: { logPath?: string }): string | undefined {
  if (!card.logPath || !existsSync(card.logPath)) return undefined;
  const m = readFileSync(card.logPath, 'utf8').match(/# output\n\n([\s\S]*?)\n\n# stderr/);
  return m?.[1]?.trim().slice(0, 4000);
}

/** True when a 5-hour window is already running, so a model call uses it instead of starting a new one. */
function windowActive(now: Date): boolean {
  return windowView(loadSnapshot()?.fiveHour, now).known;
}

/** Why a draft must wait (the running window has 0% left), or null. A draft then would only hit the limit. */
function quotaEmpty(now: Date): string | null {
  return quotaWaitReason(windowView(loadSnapshot()?.fiveHour, now));
}

/**
 * Draft blueprints that are waiting, but only while a window is active: drafting is a model call, and
 * with no active window it would start a new 5-hour window. Called whenever quota is fresh.
 */
function draftPending(now: Date): void {
  const days = loadConfig().suggestedExpiryDays;
  if (days > 0 && loadBoard().cards.some((c) => c.column === 'suggested')) updateBoard((b) => expireSuggested(b, now, days));
  if (!windowActive(now) || !claudeAvailable(loadConfig().claudeBin)) return;
  // With 0% left the cards wait (and say so) instead of failing; they stay due and draft after the reset.
  const waiting = quotaEmpty(now);
  const ids = updateBoard((b) => claimDrafts(b, now, waiting));
  for (const id of ids) blueprintInBackground(id);

  // Pictures for cards whose blueprint is ready but not drawn yet, or changed since (an edit or a redraw).
  if (!loadConfig().pictures || waiting) return;
  const toDraw = updateBoard((b) => {
    const due = b.cards.filter(
      (c) =>
        ['suggested', 'later', 'approved'].includes(c.column) &&
        c.blueprint && !c.draftingAt && !c.pictureError && (!c.advice || c.advice.lane === 'work') &&
        (!c.picture || c.picture.blueprintHash !== blueprintHash(c.blueprint)) &&
        (!c.drawingAt || Date.parse(c.drawingAt) < now.getTime() - 6 * 60_000),
    );
    for (const c of due) c.drawingAt = now.toISOString();
    return due.map((c) => c.id);
  });
  for (const id of toDraw) inBackground(['picture', id, '--quiet']);
}

function inBackground(args: string[]): void {
  const child = spawn(process.execPath, [process.argv[1]!, ...args], { detached: true, stdio: 'ignore', env: process.env });
  child.unref();
}

/** Draft the blueprint in a detached child so `later` returns at once. */
function blueprintInBackground(id: string): void {
  const child = spawn(process.execPath, [process.argv[1]!, 'blueprint', id, '--quiet'], {
    detached: true,
    stdio: 'ignore',
    env: process.env,
  });
  child.unref();
}

/** The nightly read, then distil: inside an active window only (a model call would otherwise start one). */
async function dreamNow(now: Date, opts: { force?: boolean; dryRun?: boolean; sinceMs?: number } = {}): Promise<string> {
  const config = loadConfig();
  if (opts.dryRun) {
    const r = await dream(new ClaudeRunner(config.claudeBin), { model: config.dreamModel, now, dryRun: true, sinceMs: opts.sinceMs });
    return `Would read ${r.sessions} session${r.sessions === 1 ? '' : 's'} (~${Math.round(r.readTokens / 1000)}k tokens) in ${r.chunks} call${r.chunks === 1 ? '' : 's'} with ${config.dreamModel}. Exactly what it would read: ${readLogPath(now)}`;
  }
  if (!opts.force && !windowActive(now)) return 'No active 5-hour window: reading now would start one. It runs after your next away, or add --force.';
  if (!claudeAvailable(config.claudeBin)) return `Can't find Claude Code (\`${config.claudeBin}\`).`;
  const r = await dream(new ClaudeRunner(config.claudeBin), { model: config.dreamModel, now, sinceMs: opts.sinceMs });
  const lines = [formatDream(r, config.dreamModel)];
  if (r.signals) lines.push(`Taste: ${await distillNow(new Date(), true)}`);
  lines.push(`What it read: ${readLogPath(now)}`);
  return lines.join('\n');
}

/** Distil taste from new signals, but only inside an active window (a model call would otherwise start one). */
async function distillNow(now: Date, force = false): Promise<string> {
  const config = loadConfig();
  if (!force && !windowActive(now)) return 'No active 5-hour window: distilling now would start one. It runs after your next away, or add --force.';
  if (!claudeAvailable(config.claudeBin)) return `Can't find Claude Code (\`${config.claudeBin}\`).`;
  const r = await distill(loadBoard(), new ClaudeRunner(config.claudeBin), { model: config.distillModel, cwd: chompyyHome(), now });
  if (!r.read) return 'No new signals to learn from.';
  const c = r.changes;
  const parts = [`${c.added.length} new`, `${c.extended.length} with more evidence`, `${c.ready.length} ready to ask`, `${c.retired.length} retired`];
  return `Read ${r.read} new signal(s): ${parts.join(', ')}${c.dropped ? ` (${c.dropped} thrown out for weak evidence)` : ''}. See \`chompyy taste list\`.`;
}

/** Keep a card: merge it, record it, update the live app, and bring the other cards in review up to date. */
/** Keep a card: one Keep at a time (keeplock.ts), whether you pressed it or refresh keeps a card it brought up to date. */
function keepNow(id: string, now: Date): void {
  withKeepLock(() => keepLocked(id, now));
}

function keepLocked(id: string, now: Date): void {
  const kept = getCard(loadBoard(), id);
  const files = changedFiles(kept); // read before Keep removes the branch
  console.log(keepCard(kept));
  updateBoard((b) => {
    const card = getCard(b, id);
    if (card.run) card.run.files = files;
    card.outcome = 'kept';
    card.column = 'done';
    delete card.keepWhenRefreshed;
    card.updatedAt = now.toISOString();
    recordOutcome(card, 'kept', now);
    return card;
  });
  // If this landed on what the app runs from, bring the app up to date by itself (live.ts).
  const landedOn = kept.run?.base?.branch ?? currentBranch(kept.cwd);
  if (keepAffectsLive(loadLive(), kept.cwd, landedOn)) {
    startLiveUpdate();
    console.log('Updating the app with it in the background: the CLI in seconds, the Mac app in 1–2 minutes if its code changed (`chompyy live` shows progress).');
  }
  // Main moved: cards still in review may clash with it now. Checking each one costs git time per card, so
  // that happens in the background job that also brings them up to date (refresh.ts); Keep returns at once.
  const waiting = loadBoard().cards.filter((c) => c.id !== id && c.column === 'review' && c.run?.branch);
  if (waiting.length) {
    startBackground(['refresh', '--clashing'], 'refresh.log');
    console.log(`Checking ${waiting.map((c) => '#' + c.id).join(', ')} against it in the background; any that clash get brought up to date.`);
  }
}

/** Run a chompyy command in the background, detached, so it outlives this process (and an app restart). */
function startBackground(args: string[], logName: string): void {
  const out = openSync(homePath(logName), 'a');
  spawn(process.execPath, [process.argv[1]!, ...args], { detached: true, stdio: ['ignore', out, out] }).unref();
  closeSync(out);
}

function refreshDeps(config: ReturnType<typeof loadConfig>, freshQuota: (force?: boolean) => Promise<unknown>): RefreshDeps {
  const a = awayDeps(config, freshQuota);
  return {
    runner: a.runner,
    config,
    now: () => new Date(),
    snapshot: loadSnapshot,
    out: (line) => console.log(`${new Date().toISOString().slice(0, 16)} ${line}`),
    ...(a.verify ? { verify: a.verify } : {}),
    ...(a.repoChecks ? { repoChecks: a.repoChecks } : {}),
    keep: (id) => keepNow(id, new Date()),
  };
}

/** An away run: one at a time (lock), then distil what the run taught, if anything. */
/** What an away run (and each card's worker) needs from the real world. */
function awayDeps(config: ReturnType<typeof loadConfig>, freshQuota: (force?: boolean) => Promise<unknown>): AwayDeps {
  return {
    runner: new ClaudeRunner(config.claudeBin),
    config,
    now: () => Date.now(),
    snapshot: loadSnapshot,
    plan: planWorkspace,
    prepare: prepareWorkspace,
    commitLeftovers,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms))),
    recordNeeds: (card, needs) => {
      const root = gitRoot(card.cwd);
      if (!root) return;
      const p = loadProfile(root) ?? { root, checks: [], updatedAt: new Date().toISOString() };
      saveProfile({ ...p, needs: recordNeeds(p.needs ?? [], needs, card.id, new Date().toISOString()) });
    },
    repoChecks: (card) => {
      const root = gitRoot(card.cwd);
      const p = root ? loadProfile(root) : null;
      return (p?.preflight?.results ?? []).filter((r) => r.verdict === 'ready').map((r) => ({ dir: r.check.dir, label: r.check.label }));
    },
    refreshQuota: async () => {
      await freshQuota(true);
    },
    ...(config.independentCheck
      ? {
          verify: async (ws, card) => {
            // Chompyy's own measurement: the repo's checks on the card and on the main it started from.
            const root = gitRoot(card.cwd);
            const cacheDir = homePath('cache', 'tools');
            if (!root || ws.kind !== 'worktree') return undefined;
            const baseCommit = ws.base?.commit ?? execFileSync(exe('git'), ['-C', root, 'merge-base', 'HEAD', ws.branch!], { encoding: 'utf8' }).trim();
            return verifyCard({ root, dir: ws.dir, baseCommit, cacheDir, denyRead: config.denyReadPaths, timeoutMs: config.checkTimeoutMin * 60_000, now: () => new Date() });
          },
        }
      : {}),
    out: (line) => console.log(line),
  };
}

/** The supervisor's side of a worker: run `chompyy run-card` and wait, killing it if it outlives its card. */
function isolateCard(config: ReturnType<typeof loadConfig>) {
  return (id: string, timeoutMs: number, trigger?: string) =>
    new Promise<{ exitCode: number | null; signal: string | null; stderr: string }>((resolve) => {
      const args = [process.argv[1]!, 'run-card', id, '--timeout', String(timeoutMs), ...(trigger ? ['--trigger', trigger] : [])];
      const child = spawn(process.execPath, args, { stdio: ['ignore', 'inherit', 'pipe'], env: process.env });
      const stderr = new CappedText(64 * 1024);
      child.stderr!.setEncoding('utf8');
      child.stderr!.on('data', (d: string) => {
        stderr.push(d);
        process.stderr.write(d);
      });
      // Watchdog: the card's cap, plus time for the independent check and committing, plus a margin.
      const limit = timeoutMs + (config.independentCheck ? config.checkTimeoutMin * 60_000 : 0) + 5 * 60_000;
      const dog = setTimeout(() => {
        child.kill('SIGTERM'); // the worker stops its agent's process group on SIGTERM
        setTimeout(() => child.kill('SIGKILL'), 10_000).unref();
      }, limit);
      child.on('close', (code, signal) => {
        clearTimeout(dog);
        resolve({ exitCode: code, signal, stderr: stderr.toString() });
      });
      child.on('error', (err) => {
        clearTimeout(dog);
        resolve({ exitCode: null, signal: null, stderr: String(err) });
      });
    });
}

async function runAway(ms: number, opts: { dryRun?: boolean; force?: boolean; trigger?: string }, now: Date, freshQuota: (force?: boolean) => Promise<unknown>): Promise<void> {
  const config = loadConfig();
  const release = opts.dryRun ? () => {} : takeAwayLock(now, opts.trigger ?? 'away');
  try {
    await away(ms, { ...awayDeps(config, freshQuota), isolate: isolateCard(config) }, opts);
  } finally {
    release();
  }
  // After the cards (they come first): the nightly read of your everyday sessions, once a day.
  if (!opts.dryRun && config.dream && dreamDue(new Date())) {
    try {
      console.log(`Nightly read: ${await dreamNow(new Date())}`);
    } catch (err) {
      console.log(`Nightly read: couldn't run (${err instanceof Error ? err.message : err})`);
    }
  }
  if (!opts.dryRun && config.distillAfterAway && distillDue(loadBoard(), new Date(), 0)) {
    try {
      console.log(`Taste: ${await distillNow(new Date())}`);
    } catch (err) {
      console.log(`Taste: couldn't distil (${err instanceof Error ? err.message : err})`);
    }
  }
}

async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      'no-blueprint': { type: 'boolean' },
      image: { type: 'string' },
      clashing: { type: 'boolean' },
      start: { type: 'boolean' },
      check: { type: 'boolean' },
      wait: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      force: { type: 'boolean' },
      all: { type: 'boolean' },
      share: { type: 'boolean' },
      quiet: { type: 'boolean' },
      model: { type: 'string' },
      month: { type: 'string' },
      column: { type: 'string', multiple: true },
      help: { type: 'boolean', short: 'h' },
      json: { type: 'boolean' },
      plan: { type: 'boolean' },
      refresh: { type: 'boolean' },
      'allow-keychain': { type: 'boolean' },
      'no-keychain': { type: 'boolean' },
      'to-five': { type: 'string', multiple: true },
      digest: { type: 'boolean' },
      taste: { type: 'string' },
      cards: { type: 'string' },
      ref: { type: 'string' },
      allow: { type: 'string', multiple: true },
      timeout: { type: 'string' },
      trigger: { type: 'string' },
      since: { type: 'string' },
      days: { type: 'string' },
      day: { type: 'string' },
      app: { type: 'boolean' },
      period: { type: 'string' },
    },
  });
  const [command, ...args] = values.help ? ["help"] : positionals;
  const now = new Date();
  const json = (data: unknown) => console.log(JSON.stringify(data, null, 2));
  // detect and premise only read: run once through npx, they must not point the app at npx's temporary copy.
  if (command !== 'statusline' && command !== 'detect' && command !== 'premise' && command !== 'hook') recordCliLocation();
  /** Fresh quota before anything that reads it (at most every 5 minutes unless forced). */
  const freshQuota = async (force = false) => {
    // Codex beside Claude, once you allowed it (read-only; never renews its login).
    if (loadConfig().codexQuota && codexInstalled()) await refreshCodexQuota({ force }).catch(() => null);
    // And the other agents whose limits you allowed (read-only, each at most every 5 minutes).
    await refreshLimits(loadConfig().agentLimits ?? {}, { force }).catch(() => null);
    if (loadConfig().quotaSource !== 'api') return null;
    try {
      const config = loadConfig();
      return await refreshLiveQuota({ force, allowKeychain: keychainAllowed(config), keychainOff: config.allowKeychain === false });
    } catch {
      return null;
    }
  };

  switch (command) {
    case 'statusline': {
      const sub = args[0];
      if (sub === 'on' || sub === 'off') return console.log(setStatusline(sub === 'on'));
      if (process.stdin.isTTY) return console.log(statuslineInstalled() ? 'Cache timer on in Claude Code\'s status line. Turn it off: chompyy statusline off' : 'Show the cache timer in Claude Code\'s status line: chompyy statusline on');
      // Must never fail loudly: it runs on every status bar refresh.
      let stdin = '';
      let ours = '🍪';
      try {
        stdin = await readStdin();
        const prev = loadSnapshot();
        const fresh = statuslineSnapshot(stdin, now, prev);
        if (fresh) saveSnapshot(fresh);
        const snap = fresh ?? prev ?? { capturedAt: now.toISOString() };
        ours = composeLine(statusLineText(snap, now, { samples: loadSamples(), color: true }), cacheText(stdin, now), true);
      } catch {
        /* the cookie alone */
      }
      console.log(statusLineOutput(ours, wrappedCommand(), stdin));
      return;
    }
    case 'status': {
      await freshQuota();
      draftPending(now);
      if (values.json) return json(appState(loadBoard(), loadSnapshot(), loadConfig(), now).quota);
      console.log(statusText(loadSnapshot(), now));
      const newer = updateLine(await checkForUpdate({ now, enabled: loadConfig().updateCheck, timeoutMs: 1500 }));
      if (newer) console.log(`\n${newer}`);
      return;
    }
    case 'update': {
      // Is a newer Chompyy out (npm, at most once a day), and install it: npm for the command, then the matching app.
      if (values.json) return json(await checkForUpdate({ now, enabled: loadConfig().updateCheck }));
      if (values.start) {
        startBackground(['update'], 'update.log');
        return console.log(t`Updating Chompyy in the background. The app reopens when it's done.`);
      }
      const info = await checkForUpdate({ now, force: true });
      if (values.check || !info.newer) return console.log(info.newer ? updateLine(info) : info.latest ? t`Chompyy ${info.current} is the latest.` : t`Couldn't reach npm to check. Try again later.`);
      console.log(`${new Date().toISOString().slice(0, 16)} updating ${info.current} -> ${info.latest}`);
      if (installedWithNpm()) {
        const npm = existsSync(join(dirname(process.execPath), 'npm')) ? join(dirname(process.execPath), 'npm') : 'npm';
        try {
          execFileSync(npm, ['install', '-g', `chompyy@${info.latest}`], { stdio: 'inherit' });
        } catch {
          throw new Error(t`npm couldn't install it. Run this in Terminal: npm install -g chompyy@latest`);
        }
        // The new command fetches its matching app (and reopens it) when the app is installed.
        if (process.platform === 'darwin' && installedVersion(join(homedir(), 'Applications'))) {
          execFileSync(process.execPath, [process.argv[1]!, 'app'], { stdio: 'inherit' });
        }
      } else if (process.platform === 'darwin') {
        await installApp({ version: info.latest! }); // the app's own copy of the CLI comes with it
      } else {
        return console.log(t`Run: npm install -g chompyy@latest`);
      }
      console.log(t`Updated to Chompyy ${info.latest}.`);
      return;
    }
    case 'quota': {
      if (values['allow-keychain']) setConfig('allowKeychain', true);
      if (values['no-keychain']) setConfig('allowKeychain', false);
      const r = await freshQuota(Boolean(values.refresh || values['allow-keychain']));
      if (r) console.log(r.message);
      else if (loadConfig().quotaSource !== 'api') console.log('quotaSource is "statusline" in config.json; live reading is off.');
      console.log(statusText(loadSnapshot(), now));
      return;
    }
    case 'limits': {
      // Limits for Gemini CLI, Copilot, Antigravity, Kimi Code and Grok Bot: each off until you allow it.
      const [name, sub] = args;
      const config = loadConfig();
      const allowed = { ...(config.agentLimits ?? {}) };
      if (name && (sub === 'on' || sub === 'off')) {
        const r = READERS.find((x) => x.name === name);
        if (!r) throw new Error(`No limits reader for "${name}". Agents with one: ${READERS.map((x) => x.name).join(', ')}.`);
        allowed[name] = sub === 'on';
        setConfig('agentLimits', allowed);
        if (sub === 'off') return console.log(`${r.displayName} limits off. Chompyy won't use ${r.login}.`);
        const got = (await refreshLimits(allowed, { force: true }))[name];
        if (!r.installed()) return console.log(`${r.displayName} limits on, once it's on this Mac.`);
        return console.log(got?.primary ? `${r.displayName}: ${Math.round(100 - got.primary.usedPct)}% left (${got.primary.label}). Chompyy only reads ${r.login}.` : `${r.displayName} limits on, but: ${got?.note ?? got?.connection ?? 'nothing read yet'}`);
      }
      if (name || sub) throw new Error('Usage: chompyy limits [<agent> on|off] [--json]');
      await refreshLimits(allowed, { force: Boolean(values.refresh) });
      const st = limitsState(allowed);
      if (values.json) return json(st);
      const names = Object.keys(st);
      if (!names.length) return console.log('No agent with readable limits on this Mac (Gemini CLI, Copilot, Antigravity, Kimi Code, Grok Bot).');
      for (const n of names) {
        const a = st[n]!;
        if (a.allowed !== true) console.log(`${a.displayName}: off. Turn on (uses ${a.login}, read-only): chompyy limits ${n} on`);
        else if (a.limit?.primary) console.log(`${a.displayName}: ${Math.round(100 - a.limit.primary.usedPct)}% left (${a.limit.primary.label})${a.limit.plan ? ` · ${a.limit.plan}` : ''}`);
        else console.log(`${a.displayName}: ${a.limit?.note ?? a.limit?.connection ?? 'not read yet'}`);
      }
      return;
    }
    case 'recap': {
      // The monthly recap: the month in numbers on one card, safe to share (no names).
      const r = recap(loadLedger().rows, readRuns(), loadBoard().cards, recapMonth(now, values.month));
      if (values.json) return json(r);
      if (!r.tokens) return console.log(`Nothing to recap for ${r.label} yet.`);
      console.log(`Your ${r.label} with Chompyy`);
      console.log(`  ${compactTokens(r.tokens)} tokens ($${r.costUsd.toFixed(2)} API value), about ${r.cookies.toLocaleString('en-US')} cookies`);
      if (r.busiestDay) console.log(`  Busiest day: ${r.busiestDay.day} (${compactTokens(r.busiestDay.tokens)})`);
      console.log(`  ${r.conversations} conversations on ${r.activeDays} days · ${r.cardsBaked} cards baked, ${r.kept} kept`);
      if (r.biggestBake) console.log(`  Biggest bake: ${compactTokens(r.biggestBake.tokens)} tokens in ${r.biggestBake.minutes} min`);
      return;
    }
    case 'menu': {
      // The chalkboard menu: every agent you used in the last 30 days, tokens and API value. Safe to share.
      const agents = await refreshAgents({});
      const view = usageView(loadLedger(), now, 30);
      const top = view.byModel[0]?.model ?? null;
      const m = menuFrom({ tokens: view.total.tokens, costUsd: view.total.costUsd, model: top }, agents.agents, now);
      if (values.json) return json(m);
      if (!m.items.length) return console.log('Nothing on the menu: no agent used in the last 30 days.');
      console.log('CHOMPYY CAFÉ · last 30 days');
      for (const i of m.items) console.log(`  ${i.name.padEnd(16, '.')} ${compactTokens(i.tokens).padStart(7)} · $${i.costUsd.toFixed(2)}`);
      console.log(`  ${'Total'.padEnd(16, '.')} ${compactTokens(m.total.tokens).padStart(7)} · $${m.total.costUsd.toFixed(2)}`);
      if (m.special) console.log(`Today's special: ${m.special}`);
      return;
    }
    case 'label': {
      // The nutrition label: the week's tokens as Nutrition Facts, safe to share (no names).
      let resent = 0;
      try {
        resent = impact().thisWeek.tokens;
      } catch {}
      const l = nutritionLabel(loadLedger().rows, resent, now);
      if (values.json) return json(l);
      console.log(`Nutrition Facts · ${compactTokens(l.tokens)} tokens over ${l.servings} conversations`);
      for (const x of l.lines) console.log(`  ${x.sub ? '  ' : ''}${x.name} (${x.kind})`.padEnd(38) + `${compactTokens(x.tokens).padStart(7)}  ${x.pct}%`);
      console.log(l.tip);
      return;
    }
    case 'savings': {
      // The Savings window: the week as one bar (fine vs fixable), every waste ranked with its status and
      // before → after, and one conversation step by step (savings.ts).
      let resent = 0;
      try {
        resent = impact().thisWeek.tokens;
      } catch {}
      const label = nutritionLabel(loadLedger().rows, resent, now);
      const r = await detectFull({ now });
      const cards = loadBoard().cards;
      const { total } = savedSoFar(cards.filter((c) => c.advice), now, { on: nudgeInstalled() || loadNudges().length > 0 });
      const view = savingsView({ label, detect: r, cards, saved: total ? { tokens: total.tokens, since: total.since, line: total.line } : null, scan: scan({ days: 14, now }), now, dropped: droppedKeys(), autoKeys: new Set(adviceFrom(r, { nudgeOn: nudgeInstalled() }).filter((d) => SELF_LANES.has(d.advice.lane)).map((d) => d.advice.key)) });
      if (values.json) return json(view);
      console.log(`This week: ${compactTokens(view.week.tokens)} tokens, ${view.week.parts.filter((p) => p.fixable).map((p) => `${compactTokens(p.tokens)} resent for nothing`).join('') || 'nothing resent'}.`);
      if (view.saved) console.log(view.saved.line);
      console.log(`Still fixable: ~${compactTokens(view.fixable.tokens)} tokens in ${view.fixable.days} days.\n`);
      for (const row of view.rows.slice(0, 5)) console.log(`  ${row.status.padEnd(13)} ${row.tokens === undefined ? '' : compactTokens(row.tokens).padStart(6)}  ${row.title}`);
      console.log('\nOpen it as a picture: the Savings window in the app.');
      return;
    }
    case 'stamps': {
      // The loyalty stamp card: one stamp per kept card, ten to a card. Safe to share (no titles).
      const c = stampCard(loadBoard().cards);
      if (values.json) return json(c);
      console.log(`Stamp card: ${'●'.repeat(c.stamps.length)}${'○'.repeat(c.full ? 0 : c.toGo)} (${c.stamps.length}/10)`);
      console.log(c.full ? `Card full! That's ${c.fullCards} full card${c.fullCards === 1 ? '' : 's'}: ${c.kept} kept in all.` : `${c.toGo} more kept card${c.toGo === 1 ? '' : 's'} to fill it · ${c.fullCards} full so far, ${c.kept} kept in all.`);
      return;
    }
    case 'agents': {
      // Every other coding agent codeburn reads: tokens and API value this week and over 30 and 90 days.
      const f = await refreshAgents({ force: Boolean(values.refresh) });
      if (values.json) return json(f);
      if (!f.agents.length) return console.log('No other agent used on this Mac in the last 90 days.');
      const usd = (n: number) => `$${n.toFixed(2)}`;
      for (const a of f.agents.slice(0, 5)) {
        console.log(`${a.displayName}: ${compactTokens(a.week.tokens)} this week · ${compactTokens(a.month.tokens)} in 30 days · ${compactTokens(a.quarter.tokens)} in 90 days (${usd(a.quarter.costUsd)})`);
      }
      if (f.agents.length > 5) console.log(`…and ${f.agents.length - 5} more: chompyy agents --json`);
      return;
    }
    case 'codex': {
      // The second provider: Codex's limits (read-only login).
      const sub = args[0];
      if (sub === 'on') {
        setConfig('codexQuota', true);
        const r = await refreshCodexQuota({ force: true });
        return console.log(r.ok ? `Codex quota on. ${r.message} Chompyy only reads Codex's login; it never renews or changes it.` : `Codex quota on, but: ${r.message}`);
      }
      if (sub === 'off') {
        setConfig('codexQuota', false);
        return console.log("Codex quota off. Chompyy won't read Codex's login.");
      }
      if (sub) throw new Error('Usage: chompyy codex [on|off] [--json]');
      if (!codexInstalled()) return console.log('Codex isn\'t on this Mac (no ~/.codex).');
      const config = loadConfig();
      if (config.codexQuota) await refreshCodexQuota({ force: Boolean(values.refresh) });
      const p = providersState(config, now).codex!;
      if (values.json) return json(p);
      if (!config.codexQuota) return console.log("Codex quota is off. Turn it on (reads Codex's saved login, never changes it): chompyy codex on");
      if (!p.fiveHour.known) return console.log(p.note ?? 'No Codex quota yet.');
      const pct = (n: number) => `${Math.round(n)}%`;
      console.log(`Codex${p.plan ? ` ${p.plan}` : ''}: 5h ${pct(p.fiveHour.leftPct)} left${p.sevenDay.known ? ` · week ${pct(p.sevenDay.usedPct)} used` : ''}`);
      if (p.usage) console.log(`Tokens: ${compactTokens(p.usage.today.tokens)} today ($${p.usage.today.costUsd.toFixed(2)}) · ${compactTokens(p.usage.week.tokens)} this week ($${p.usage.week.costUsd.toFixed(2)})`);
      return;
    }
    case 'state': {
      const refreshed = await freshQuota(Boolean(values.refresh));
      draftPending(now);
      // A card left in running by an away run that died shouldn't look like it's still working.
      if (!awayRunning() && loadBoard().cards.some((c) => c.column === 'running')) updateBoard((b) => recoverRunning(b, now, planWorkspace));
      // What the quota check just did, so the app's Refresh button can say it instead of looking dead.
      const quotaRefresh = values.refresh ? (refreshed ? { ok: refreshed.ok, message: refreshed.message } : { ok: false, message: 'Live quota reading is off (quotaSource in config.json).' }) : null;
      return json({ ...appState(loadBoard(), loadSnapshot(), loadConfig(), now), quotaRefresh });
    }
    case 'live': {
      const sub = args[0] ?? 'status';
      if (sub === 'set') {
        const live = liveSet(need(args[1], 'chompyy live set <your Chompyy checkout> [branch]'), args[2] ?? 'main');
        console.log(`Live copy at ${live.dir}, following ${live.branch}. Building it now…`);
        liveUpdateLocked();
        return console.log(formatLive(loadLive()));
      }
      if (sub === 'off') {
        liveOff();
        return console.log('The app no longer follows the live copy; it uses whichever chompyy CLI runs next.');
      }
      if (sub === 'update') {
        const state = liveUpdateLocked();
        if (!state) console.log('An update is already running; it will pick up the newest main when it finishes.');
        if (state?.error) process.exitCode = 1;
        return;
      }
      return console.log(formatLive(loadLive()));
    }
    case 'app': {
      const have = installedVersion(join(homedir(), 'Applications'));
      if (!have || !isNewer(have, cliVersion())) console.log(`Downloading Chompyy ${cliVersion()} for Mac…`);
      const r = await installApp();
      if (r.kept) console.log(`Opened Chompyy ${r.kept}. Kept it: this chompyy command is older (${cliVersion()}).\nUpdate the command: npm install -g chompyy@latest`);
      else console.log(`Installed ${r.at} and opened it. Look for the cookie in your menu bar.`);
      return;
    }
    case 'history': {
      const scan = scanHistory();
      if (values.digest) return console.log(buildDigest(scan.sessions).text || '(nothing to read)');
      const { included, text } = buildDigest(scan.sessions);
      const retention = historyRetention();
      const projects = [...new Set(scan.sessions.map((s) => s.project))];
      const info = {
        sessions: scan.sessions.length,
        projects: projects.length,
        projectNames: projects.map((p) => p.split('/').pop()),
        from: scan.from,
        to: scan.to,
        skipped: scan.skipped,
        digest: { sessions: included.length, chars: text.length },
        retention,
      };
      if (values.json) return json(info);
      console.log(`${info.sessions} interactive sessions in ${info.projects} projects, ${(scan.from ?? '').slice(0, 10)} to ${(scan.to ?? '').slice(0, 10)}`);
      console.log(`Skipped: ${scan.skipped.headless} headless runs, ${scan.skipped.temp} in temp folders, ${scan.skipped.empty} empty`);
      console.log(`Would send: the newest ${included.length} sessions, ${text.length} characters (see it: chompyy history --digest)`);
      console.log(`Claude Code keeps transcripts ${retention.days} days${retention.isDefault ? ' (default; raise it with chompyy keep-history 365)' : ''}`);
      return;
    }
    case 'coldstart': {
      const sub = args[0];
      if (sub === 'show') {
        const cs = loadColdStart();
        if (values.json) return json(cs);
        return console.log(cs ? formatColdStart(cs) : 'No cold start yet. Run `chompyy coldstart`.');
      }
      if (sub === 'accept') {
        const list = (v?: string) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
        const r = acceptColdStart({ taste: list(values.taste), cards: list(values.cards) }, now);
        if (values.json) return json(r);
        console.log(`Added ${r.taste.length} taste line(s) to taste.md and ${r.cards.length} card(s) to suggested${r.cards.length ? ` (${r.cards.map((c) => `#${c.id}`).join(', ')})` : ''}.`);
        draftPending(now);
        return;
      }
      if (sub === 'forget') return console.log(forgetColdStart() ? 'Forgot the cold start proposals. Accepted taste lines stay in taste.md.' : 'Nothing to forget.');
      if (sub) throw new Error('Usage: chompyy coldstart [show|accept|forget]');
      await freshQuota();
      if (!values.force && !windowActive(now)) throw new Error('No active 5-hour window: reading your history would start one. Try again while you are using Claude Code, or add --force.');
      const config = loadConfig();
      if (!claudeAvailable(config.claudeBin)) throw new Error(`Can't find Claude Code (\`${config.claudeBin}\`).`);
      const cs = await runColdStart(scanHistory(), new ClaudeRunner(config.claudeBin), { model: config.coldStartModel, cwd: chompyyHome(), now, existing: loadBoard().cards.map((c) => c.title) });
      if (values.json) return json(cs);
      console.log(formatColdStart(cs));
      return;
    }
    case 'keep-history': {
      const days = Number(need(args[0], 'chompyy keep-history <days>'));
      if (!Number.isInteger(days) || days < 1) throw new Error('Days must be a whole number, e.g. 365.');
      const r = keepHistory(days);
      console.log(`Claude Code now keeps transcripts for ${days} days (was ${r.before ?? '30, the default'}). Changed ${r.path}.`);
      return;
    }
    case 'version':
      console.log(cliVersion());
      return;
    case 'projects': {
      const list = recentProjects(loadBoard());
      if (values.json) return json(list);
      for (const p of list) console.log(`${p.name.padEnd(28)} ${p.path}${p.isGit ? '' : '  (not a git repo)'}`);
      return;
    }
    case 'five-star': {
      // Options for "what would have made it a 5?", written for this card; cached on the card.
      const id = need(args[0], 'chompyy five-star <id>');
      const card = getCard(loadBoard(), id);
      if (card.fiveStarOptions?.length) return json(card.fiveStarOptions);
      await freshQuota();
      // A model call with no active window would start one, so fall back to generic options then.
      if (!windowActive(now) || !claudeAvailable(loadConfig().claudeBin)) return json(GENERIC_FIVE_STAR);
      try {
        const view = cardView(card);
        const options = await draftFiveStarOptions(
          { idea: card.idea, blueprint: card.blueprint, summary: fullOutput(card) ?? card.run?.summary, files: view.files },
          new ClaudeRunner(loadConfig().claudeBin),
          { model: loadConfig().blueprintModel, cwd: chompyyHome() },
        );
        updateBoard((b) => {
          getCard(b, id).fiveStarOptions = options;
        });
        return json(options);
      } catch {
        return json(GENERIC_FIVE_STAR);
      }
    }
    case 'signals': {
      const path = homePath('signals.jsonl');
      const lines = existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean) : [];
      const items = lines.flatMap((l) => {
        try {
          return [JSON.parse(l)];
        } catch {
          return [];
        }
      });
      if (values.json) return json(items.reverse());
      for (const s of items) {
        if (s.kind === 'coldstart') {
          console.log(`${s.at.slice(0, 16)}  coldstart  kept: ${[...s.accepted.taste, ...s.accepted.cards].join('; ') || '-'}  left out: ${[...s.declined.taste, ...s.declined.cards].join('; ') || '-'}`);
          continue;
        }
        console.log(`${s.at.slice(0, 16)}  #${s.card}  ${s.kind ?? 'rating'}  ${s.rating ? `${s.rating}/5 ` : ''}${s.reason ?? s.text ?? ''}${s.toFive ? `  → to make it a 5: ${s.toFive.join('; ')}` : ''}`);
      }
      return;
    }
    case 'edit-blueprint': {
      const id = need(args[0], 'chompyy edit-blueprint <id>  (new blueprint on stdin)');
      const text = await readStdin();
      const card = updateBoard((b) => editBlueprint(b, id, text, now));
      console.log(`✏️  #${card.id} blueprint updated.`);
      return;
    }
    case 'edit-idea': {
      const id = need(args[0], 'chompyy edit-idea <id>  (new idea on stdin)');
      const text = await readStdin();
      const card = updateBoard((b) => editIdea(b, id, text, now));
      console.log(`✏️  #${card.id} idea updated: ${card.title}`);
      if (card.blueprint) console.log(`   Its blueprint was drafted from the old idea; redraft with: chompyy blueprint ${card.id}`);
      return;
    }
    case 'answer': {
      const id = need(args[0], 'chompyy answer <id>  (answers on stdin)');
      const text = args.slice(1).join(' ').trim() || (await readStdin());
      const card = updateBoard((b) => answerCard(b, id, text, now));
      console.log(t`💬 #${card.id} answered and back in approved; the next away run continues it.`);
      return;
    }
    case 'eat-tokens': {
      await freshQuota();
      const snapshot = loadSnapshot();
      console.log(statusText(snapshot, now));
      const view = windowView(snapshot?.fiveHour, now);
      if (!view.known) {
        console.log('\nNo leftover window can be planned: refresh the Claude Code status line first.');
        return;
      }
      const eligible = loadBoard().cards.filter((card) => card.column === 'approved' || card.column === 'later');
      const runs = readRuns();
      if (!eligible.length) {
        console.log('\nNo cards to consider. Park an idea with `chompyy later "<idea>"`.');
        return;
      }
      console.log(`\n${Math.round(view.leftPct)}% left until reset (${formatDuration(view.msLeft)}). Choose from these cards:`);
      for (const card of eligible) {
        const state = card.column === 'approved' ? 'approved · ready' : 'later · approve to run';
        console.log(`  #${card.id} ${card.title} [${state}]`);
        if (card.column === 'later' && !card.blueprint?.trim()) console.log('      blueprint needed before approval');
        console.log(`      ${formatCostRange(costRange(card, runs), hitRate(runs))}`);
      }
      console.log('\nThis is a read-only list. Start selected work with `chompyy away <duration>`.');
      return;
    }
    case 'later': {
      const idea = need(args.join(' ').trim(), 'chompyy later "<idea>"');
      // A bad picture throws inside updateBoard, so the board isn't saved and no card is left behind.
      const card = updateBoard((b) => {
        const added = addCard(b, idea, process.cwd(), now, 'later', branchOf(process.cwd()));
        if (values.image !== undefined) attachImage(added, resolve(values.image));
        return added;
      });
      console.log(t`📥 #${card.id} parked in later: ${card.title}`);
      if (values['no-blueprint']) {
        updateBoard((b) => {
          getCard(b, card.id).noAutoDraft = true;
        });
        return;
      }
      if (!claudeAvailable(loadConfig().claudeBin)) {
        console.log(`   (claude CLI not found; draft the blueprint later with \`chompyy blueprint ${card.id}\`)`);
        return;
      }
      if (values.wait) {
        try {
          console.log('\n' + (await blueprintCard(card.id)));
        } catch (err) {
          console.log(`   blueprint failed: ${err instanceof Error ? err.message : err}`);
        }
        return;
      }
      await freshQuota();
      if (!windowActive(now)) {
        console.log(t`   the blueprint waits until your 5-hour window is active (drafting now would start a new window)`);
        return;
      }
      const waiting = quotaEmpty(now);
      if (waiting) {
        updateBoard((b) => {
          getCard(b, card.id).blueprintWaiting = waiting;
        });
        console.log(`   ${waiting}`);
        return;
      }
      updateBoard((b) => {
        getCard(b, card.id).draftingAt = now.toISOString();
      });
      blueprintInBackground(card.id);
      console.log(`   drafting the blueprint in the background; see it with \`chompyy show ${card.id}\``);
      return;
    }
    case 'board': {
      const cols = (values.column ?? []).flatMap((c) => c.split(',')) as Column[];
      const bad = cols.filter((c) => !COLUMNS.includes(c));
      if (bad.length) throw new Error(`Unknown column(s): ${bad.join(', ')}. Columns: ${COLUMNS.join(', ')}`);
      if (values.json) return json(loadBoard().cards.filter((c) => !cols.length || cols.includes(c.column)));
      console.log(formatBoard(loadBoard(), cols.length ? cols : COLUMNS));
      return;
    }
    case 'show': {
      const card = getCard(loadBoard(), need(args[0], 'chompyy show <id>'));
      if (values.json) return json(cardView(card));
      console.log(formatCard(card));
      if (!card.run) console.log(`\n${formatCostRange(costRange(card, readRuns()), hitRate(readRuns()))}`);
      else if (card.run.cost?.fiveHourPct != null) console.log(`used ${card.run.cost.fiveHourPct}% of the 5h window${card.run.trigger ? ` · started by the ${card.run.trigger} trigger` : ''}`);
      return;
    }
    case 'tokens': {
      // Exact tokens per run (tokens.ts). Runs from before 2026-11-19 are filled in from their saved stream logs.
      const filled = backfillTokens();
      const rows = readRuns().filter((r) => r.tokens);
      if (values.json) return json(rows.map((r) => ({ at: r.at, card: r.card, title: r.title, status: r.status, ...r.tokens })));
      if (filled) console.log(`Filled in exact tokens for ${filled} earlier run(s) from their logs.\n`);
      if (!rows.length) return console.log('No runs with exact token counts yet: they are recorded from the next away run on.');
      for (const r of rows.slice(-20)) console.log(`${r.at.slice(0, 16).replace('T', ' ')}  #${r.card.padEnd(4)} ${formatTokens(r.tokens!)}\n                    ${r.title}`);
      const sum = rows.reduce((a, r) => a + r.tokens!.costUsd, 0);
      const all = rows.reduce((a, r) => a + totalTokens(r.tokens!), 0);
      console.log(`\n${rows.length} run(s): ${compact(all)} tokens, $${sum.toFixed(2)} at API prices (median $${median(rows.map((r) => r.tokens!.costUsd)).toFixed(2)} per run)`);
      return;
    }
    case 'picture': {
      const id = need(args[0], 'chompyy picture <id> [--model sonnet]');
      await freshQuota();
      if (!values.force && !windowActive(now)) throw new Error('No active 5-hour window: drawing would start one. Add --force to draw anyway.');
      const path = await pictureCard(id, values.model);
      if (!values.quiet) console.log(`Drew the picture for #${id}: ${path}`);
      return;
    }
    case 'blueprint': {
      const id = need(args[0], 'chompyy blueprint <id> [--model haiku]');
      const text = await blueprintCard(id, values.model);
      if (!values.quiet) console.log(text);
      return;
    }
    case 'approve': {
      const id = need(args[0], 'chompyy approve <id> [--allow network:host] [--allow "command:swiftc *"]');
      // The permission plan: what you allow here is all the run gets beyond the box's defaults (none by default).
      const allow = values.allow ?? [];
      const bad = allow.filter((a) => !parsePermission(a));
      if (bad.length) throw new Error(`Not a permission: ${bad.join(', ')}. Use network:<domain> or "command:<program> *".`);
      // Advice cards (chompyy advise): what approving does depends on the lane, not an away run.
      const adv = getCard(loadBoard(), id);
      if (adv.advice && adv.advice.lane !== 'work') {
        if (adv.column !== 'suggested' && adv.column !== 'later') throw new Error(`Card #${adv.id} is in ${adv.column}; only a suggested card can be approved.`);
        console.log(updateBoard((b) => approveAdvice(getCard(b, id), now)));
        for (const line of updateBoard((b) => applyDue(b, now))) console.log(`   ${line}`);
        return;
      }
      const card = updateBoard((b) => {
        const c = moveCard(b, id, 'approved', now);
        if (allow.length) c.permissions = [...new Set(allow)];
        else delete c.permissions;
        return c;
      });
      console.log(approvedText(card.id, overlaps(card, loadBoard().cards)));
      return;
    }
    case 'drop': {
      const card = updateBoard((b) => dropCard(b, need(args[0], 'chompyy drop <id>'), now));
      console.log(t`🗑  #${card.id} dropped: ${card.title}`);
      return;
    }
    case 'preflight': {
      // Run the repo's checks on clean latest main, in the away box and outside it (research/away-readiness.md).
      const root = gitRoot(args[0] ?? process.cwd());
      if (!root) throw new Error('Not in a git repo. Usage: chompyy preflight [path-to-repo]');
      const config = loadConfig();
      console.log(`Checking ${root} on its latest main, in the away box and outside it…`);
      const result = await preflight(root, { cacheDir: homePath('cache', 'tools'), denyRead: config.denyReadPaths, timeoutMs: config.checkTimeoutMin * 60_000, ...(values.ref ? { ref: values.ref } : {}) });
      const before = loadProfile(root);
      saveProfile({ root, checks: result.results.map((r) => r.check), updatedAt: result.at, preflight: result, ...(before?.needs ? { needs: before.needs } : {}) });
      if (values.json) return json(result);
      console.log(formatPreflight(result));
      return;
    }
    case 'run-card': {
      // A worker started by an away run: one card in its own process, so a crash ends only this card.
      const id = need(args[0], 'chompyy run-card <id> --timeout <ms>');
      const config = loadConfig();
      await runCard(id, Number(values.timeout) || config.cardTimeoutMin * 60_000, awayDeps(config, freshQuota), values.trigger);
      return;
    }
    case 'away': {
      const ms = parseDuration(need(args[0], 'chompyy away <1h|30m> [--dry-run] [--force]'));
      const config = loadConfig();
      await freshQuota(true);
      const gate = budgetGate(loadSnapshot(), config, now);
      console.log(statusText(loadSnapshot(), now));
      console.log(`gate       ${gate.ok ? 'open' : values.force ? 'closed, forced open' : 'closed'}${[...gate.reasons, ...gate.notes].map((r) => `\n           · ${r}`).join('')}\n`);
      await runAway(ms, { dryRun: values['dry-run'], force: values.force }, now, freshQuota);
      return;
    }
    case 'tick': {
      // Run by the LaunchAgent every 5 minutes. Prints one line per tick to tick.log.
      await freshQuota();
      const config = loadConfig();
      // Approved settings advice goes in once no Claude Code session is active.
      try {
        updateBoard((b) => applyDue(b, now));
      } catch {}
      // Did it work? Re-measure applied advice once an hour (a transcript scan, so not every tick).
      if (now.getMinutes() < 5) {
        try {
          updateBoard((b) => checkWorked(b, now));
        } catch {}
      }
      // Routines that are due get a fresh copy in Approved; the gate below runs it on capacity that would reset unused.
      try {
        for (const c of updateBoard((b) => queueRoutines(b, now))) console.log(`${now.toISOString().slice(0, 16)} routine #${c.fromRoutine}: copy #${c.id} approved`);
      } catch {}
      const board = loadBoard();
      // Refreshes that waited for quota (refresh.ts) go as soon as there is some again.
      if (board.cards.some((c) => c.column === 'review' && c.refresh?.state === 'waiting') && !refreshGate(loadSnapshot(), now)) {
        await withRefreshLock(() => refreshClashing(refreshDeps(config, freshQuota)));
      }
      // Sent cards' PRs (updatepr.ts): every 30 minutes, fetch GitHub's main and fit any PR that now clashes; a PR that
      // waited for quota goes as soon as there is some.
      const prWaiting = board.cards.some((c) => c.prUpdate?.state === 'waiting');
      if ((prWaiting || now.getMinutes() % 30 < 5) && !awayRunning() && !refreshGate(loadSnapshot(), now) && outboxes(board.cards).some((o) => o.cards.some((c) => c.pr))) {
        try {
          await withRefreshLock(() => updateClashingPrs(refreshDeps(config, freshQuota)));
        } catch (e) {
          console.log(`${now.toISOString().slice(0, 16)} update PR: ${e instanceof Error ? e.message : e}`);
        }
      }
      const d = decideTrigger(now, loadSnapshot(), config, loadTriggerState().fired, awayQueue(board).length, Boolean(awayRunning()));
      const stamp = now.toISOString().slice(0, 16);
      if (!d.fire) {
        noteTick(now, d.why);
        // Nightly consolidation: at bedtime, distil taste even when no card runs.
        if (config.bedtime && config.dream && bedtimeKey(now, config.bedtime, config.bedtimeWindowMin) && !awayRunning() && windowActive(now) && dreamDue(now)) {
          console.log(`${stamp} bedtime · nightly read: ${await dreamNow(now).catch((e) => String(e))}`);
        } else if (config.bedtime && bedtimeKey(now, config.bedtime, config.bedtimeWindowMin) && !awayRunning() && windowActive(now) && distillDue(board, now, 12 * 3600_000)) {
          console.log(`${stamp} bedtime · taste: ${await distillNow(now).catch((e) => String(e))}`);
        } else if (values.json || process.stdout.isTTY) console.log(`${stamp} ${d.why}`);
        return;
      }
      markFired(d.key, now, d.why);
      console.log(`${stamp} ▶ ${d.why}: away for ${formatDuration(d.durationMs)}`);
      await runAway(d.durationMs, { trigger: d.kind }, now, freshQuota);
      return;
    }
    case 'triggers': {
      const sub = args[0];
      if (sub === 'on') {
        const path = installAgent();
        const c = loadConfig();
        console.log(`Triggers on: ${path} runs \`chompyy tick\` every 5 minutes.`);
        console.log(`  last hour before a reset: ${c.lastHourTrigger ? `on (with ≥${c.lastHourMinLeftPct}% left)` : 'off'} · bedtime: ${c.bedtime ?? 'not set (chompyy bedtime 23:30)'} · missed reset: ${c.missedReset ? 'on' : 'off'}`);
        return;
      }
      if (sub === 'off') return console.log(uninstallAgent() ? `Triggers off: removed the ${schedulerName()}.` : 'Triggers were already off.');
      if (sub) throw new Error('Usage: chompyy triggers [on|off]');
      const c = loadConfig();
      const st = loadTriggerState();
      if (values.json) return json({ installed: agentInstalled(), lastHour: c.lastHourTrigger, lastHourMinLeftPct: c.lastHourMinLeftPct, bedtime: c.bedtime, missedReset: c.missedReset, ...st });
      console.log(`schedule     ${agentInstalled() ? `on (${schedulerName()}, every 5 minutes)` : 'off (turn on: chompyy triggers on)'}`);
      console.log(`last hour    ${c.lastHourTrigger ? `on, with ≥${c.lastHourMinLeftPct}% of the window left` : 'off'}`);
      console.log(`bedtime      ${c.bedtime ?? 'not set'}`);
      console.log(`missed reset ${c.missedReset ? 'on, approved cards run on the first tick after an unused reset' : 'off'}`);
      if (st.lastTickAt) console.log(`last tick    ${st.lastTickAt.slice(0, 16).replace('T', ' ')}: ${st.lastDecision ?? ''}`);
      return;
    }
    case 'nightcap': {
      // The evening offer in the panel: run approved cards at bedtime, or skip tonight.
      const sub = args[0];
      const now2 = now;
      if (sub === 'on') {
        const clock = args[1] ?? loadConfig().bedtime ?? '23:30';
        parseClock(clock);
        setConfig('bedtime', clock);
        installAgent();
        return console.log(t`🌙 Tonight at ${clock}: approved cards run while you sleep.`);
      }
      const cap = nightcapNow(loadBoard(), loadConfig(), now2);
      if (sub === 'skip' || sub === 'not-tonight') {
        if (!cap) return console.log(t`Nothing planned for tonight.`);
        markFired(cap.key, now2, 'skipped tonight from the panel');
        return console.log(cap.phase === 'offer' ? t`Not tonight. Ask again tomorrow evening.` : t`Skipping tonight. Back tomorrow at ${cap.bedtime}.`);
      }
      if (sub === 'unskip') {
        if (!cap || cap.phase !== 'skipped') return console.log(t`Tonight is not skipped.`);
        unmarkFired(cap.key);
        return console.log(t`Back on: tonight at ${cap.bedtime}.`);
      }
      if (sub) throw new Error('Usage: chompyy nightcap [on [23:30]|skip|unskip]');
      if (values.json) return json(cap);
      if (!cap) return console.log(t`No nightcap now: it shows in the evening when cards are approved.`);
      const line = { offer: t`Leave it to me tonight? ${cap.cards} card(s) could run at ${cap.bedtime}: chompyy nightcap on ${cap.bedtime}`,
        armed: t`Tonight at ${cap.bedtime}: ${cap.cards} card(s) run while you sleep. Skip: chompyy nightcap skip`,
        skipped: t`Skipping tonight. Back on: chompyy nightcap unskip`, running: t`Running your cards. Sleep well.` }[cap.phase];
      console.log(`🌙 ${line}`);
      if (cap.room) console.log(`   ${roomLine(cap.cards, cap.room)}`);
      return;
    }
    case 'demon': {
      // Demon mode: run approved cards in the last hour of a window that would otherwise reset unused.
      const sub = args[0];
      if (sub === 'on') {
        setConfig('lastHourTrigger', true);
        installAgent();
        return console.log(t`😈 Demon mode on: in the last hour before a reset, Chompyy eats what's left (with ≥${loadConfig().lastHourMinLeftPct}% left).`);
      }
      if (sub === 'off') {
        setConfig('lastHourTrigger', false);
        const c = loadConfig();
        if (!c.bedtime && !c.missedReset) uninstallAgent();
        return console.log(t`Demon mode off. Leftover windows just reset.`);
      }
      if (sub) throw new Error('Usage: chompyy demon [on|off]');
      await freshQuota();
      const snap = loadSnapshot();
      const config = loadConfig();
      const offer = demonOffer(windowView(snap?.fiveHour, now), pacing(snap, loadSamples(), now, config.bedtime).fiveHourForecast,
        loadBoard().cards.filter((c) => c.column === 'approved').length, awayRunning() !== null);
      const auto = config.lastHourTrigger && agentInstalled();
      if (values.json) return json({ offer, auto });
      console.log(offer
        ? `😈 ~${offer.unusedPct}% of this window resets unused. Eat it: chompyy away ${offer.duration} (${offer.cards} card${offer.cards === 1 ? '' : 's'} ready).`
        : 'Nothing to eat right now: Chompyy offers in the last 90 minutes when 20% or more would go unused and a card is approved.');
      console.log(`Every window: ${auto ? 'on' : 'off (chompyy demon on)'}`);
      return;
    }
    case 'logs': {
      const path = exportLog(now);
      const message = t`Read it, then attach it to your bug report: ${path}`;
      return values.json ? json({ path, message }) : console.log(message);
    }
    case 'settings': {
      if (args[0]) return console.log(changeSetting(args[0], args[1]));
      const view = settingsView(loadConfig());
      if (values.json) return json(view);
      return console.log(settingsText(view));
    }
    case 'bedtime': {
      const v = need(args[0], 'chompyy bedtime <23:30|off>');
      if (v === 'off') {
        setConfig('bedtime', null);
        return console.log('Bedtime trigger off.');
      }
      parseClock(v);
      setConfig('bedtime', v);
      console.log(`Bedtime set to ${v}: approved cards run then, with the window that is left.${agentInstalled() ? '' : ' Turn triggers on with `chompyy triggers on`.'}`);
      return;
    }
    case 'plan-price': {
      const v = need(args[0], 'chompyy plan-price <dollars per month | auto>');
      const n = Number(v);
      if (v !== 'auto' && !(Number.isFinite(n) && n > 0)) throw new Error('Usage: chompyy plan-price <dollars per month | auto>');
      setConfig('planPriceUsd', v === 'auto' ? null : n);
      console.log(v === 'auto' ? 'Plan price: the list price for the plan Chompyy sees.' : `Plan price: $${n} a month.`);
      return;
    }
    case 'last-hour': {
      const v = need(args[0], 'chompyy last-hour <on|off>');
      if (v !== 'on' && v !== 'off') throw new Error('Usage: chompyy last-hour <on|off>');
      setConfig('lastHourTrigger', v === 'on');
      console.log(`Last-hour trigger ${v}.${v === 'on' && !agentInstalled() ? ' Turn triggers on with `chompyy triggers on`.' : ''}`);
      return;
    }
    case 'missed-reset': {
      const v = need(args[0], 'chompyy missed-reset <on|off>');
      if (v !== 'on' && v !== 'off') throw new Error('Usage: chompyy missed-reset <on|off>');
      setConfig('missedReset', v === 'on');
      console.log(`Missed-reset trigger ${v}.${v === 'on' ? ` Only cards already approved (chompyy approve) run; the budget gate still decides.${agentInstalled() ? '' : ' Turn triggers on with `chompyy triggers on`.'}` : ''}`);
      return;
    }
    case 'trace': {
      const q = need(args[0], 'chompyy trace <conversation id> [--json]   (ids: chompyy usage --json)');
      const ticked = new Set(cachedWorkspaces(now).filter((w) => w.ticked).map((w) => w.path));
      const t = traceSession(q, { showPrompts: (ws) => ticked.has(ws) });
      if (!t) throw new Error(q.startsWith('chompyy-card-') ? 'Away runs keep no transcript (only their recorded totals, in chompyy usage).' : `No conversation "${q}" on this Mac.`);
      if (values.json) return json(t);
      console.log(formatTrace(t));
      return;
    }
    case 'usage': {
      const period = (values.period ?? '') as Period;
      if (values.period && !PERIODS.includes(period)) throw new Error(`Usage: chompyy usage [--period ${PERIODS.join('|')}] [--days 7] [--json]`);
      const days = period ? periodDays(period, now) : values.days ? Number(values.days) : 7;
      if (!Number.isInteger(days) || days < 1 || days > 400) throw new Error('Usage: chompyy usage [--period today|7d|30d|month] [--days 7] [--json]');
      // Titles only for workspaces the nightly read may see (your ticks); numbers count everywhere.
      const ticked = new Set(cachedWorkspaces(now).filter((w) => w.ticked).map((w) => w.path));
      const canShow = (ws: string) => ticked.has(ws);
      const ledger = loadLedger();
      const view = usageView(ledger, now, days, 25, canShow);
      const to = now.toISOString();
      const cmp = compare(ledger, now, { label: loadLiveState().plan ?? null, priceUsd: loadConfig().planPriceUsd });
      const kinds = byKind(ledger, view.from, to);
      const prs = prCosts(ledger, view.from, to, canShow);
      // For the app: 12 weeks of days (the calendar), this week (the menu bar), the chosen period with kinds of
      // work and pull requests, and the comparisons, in one call.
      if (values.json && values.app) {
        const long = usageView(ledger, now, 84, 0, canShow);
        const week = usageView(ledger, now, 7, 10, canShow);
        return json({ generatedAt: to, period: period || `${days}d`, days: long.days, today: long.today, week, view: { ...view, byKind: kinds, prs }, compare: cmp, unpriced: long.unpriced, punchcard: punchcard(ledger.rows, now) });
      }
      if (values.json) return json({ ...view, byKind: kinds, prs, compare: cmp });
      console.log(formatUsage(view, homedir()));
      console.log(formatExtras(kinds, prs, cmp));
      return;
    }
    case 'dream': {
      const sub = args[0];
      if (sub === 'workspaces') {
        if (values.json) return json(cachedWorkspaces(now, 0));
        return console.log(formatWorkspaces(cachedWorkspaces(now, 0)));
      }
      if (sub === 'tick' || sub === 'untick') {
        const w = setTicked(need(args.slice(1).join(' ') || undefined, `chompyy dream ${sub} <folder>`), sub === 'tick', now);
        return console.log(`${w.ticked ? 'Ticked' : 'Unticked'} ${w.path}: the nightly read ${w.ticked ? 'will learn from' : "won't read"} its sessions.`);
      }
      if (sub === 'on' || sub === 'off') {
        setConfig('dream', sub === 'on');
        return console.log(`Nightly read ${sub}.`);
      }
      if (sub) throw new Error('Usage: chompyy dream [workspaces | tick <folder> | untick <folder> | on | off] [--dry-run] [--force] [--since 7d]');
      console.log(await dreamNow(now, { force: Boolean(values.force), dryRun: Boolean(values['dry-run']), sinceMs: values.since ? parseDuration(values.since) : undefined }));
      return;
    }
    case 'distill': {
      console.log(await distillNow(now, Boolean(values.force)));
      return;
    }
    case 'detect': {
      const r = await detectFull({ days: values.days ? Number(values.days) : 30, now });
      if (values.json) return json(r);
      console.log(detectText(r, { all: Boolean(values.all), projects: projectsDir().replace(homedir(), '~') }).join('\n'));
      return;
    }
    case 'advise': {
      // The detective, step 3: findings become suggested cards. `advise apply`: apply approved settings advice
      // once no Claude Code session is active (the app asks every minute).
      if (args[0] === 'apply') {
        const lines = updateBoard((b) => applyDue(b, now));
        if (values.json) return json(lines);
        return console.log(lines.length ? lines.join('\n') : 'Nothing waiting to be applied.');
      }
      const found = await detectFull({ now });
      if (args[0] === 'fix') {
        // "Fix these for me" (Savings window): cards for every finding, then approve what Chompyy can do itself.
        updateBoard((b) => runAdvise(b, now, found));
        const res = updateBoard((b) => fixForMe(b, now));
        const applied = updateBoard((b) => applyDue(b, now));
        if (values.json) return json({ approved: res.approved.map((c) => ({ id: c.id, title: c.title, lane: c.advice!.lane })), needsYou: res.needsYou, applied });
        if (!res.approved.length) return console.log(`Nothing Chompyy can fix by itself right now.${res.needsYou ? ` ${res.needsYou} need you: habits and steps only you can take.` : ''}`);
        console.log(`Fixing ${res.approved.length}:`);
        for (const c of res.approved) console.log(`  #${c.id} ${c.title} · ${c.advice!.lane === 'work' ? 'runs in the next away run' : 'settings, once no session has run for 10 min (Undo any time)'}`);
        for (const line of applied) console.log(`   ${line}`);
        if (res.needsYou) console.log(`${res.needsYou} need you: habits and steps only you can take.`);
        return;
      }
      const res = updateBoard((b) => runAdvise(b, now, found));
      if (values.json) return json({ added: res.added.map((c) => c.id), updated: res.updated.map((c) => c.id), skipped: res.skipped });
      return console.log(adviseText(res));
    }
    case 'receipt': {
      // The Sunday bake-sale receipt: the week in counts, tokens and dollars, safe to share (no names).
      let resent: { thisWeek: number; lastWeek: number } | null = null;
      try {
        const i = impact();
        resent = { thisWeek: i.thisWeek.tokens, lastWeek: i.lastWeek.tokens };
      } catch {}
      const r = receipt(readRuns(), loadBoard().cards, resent, now);
      if (values.json) return json(r);
      return console.log(receiptText(r));
    }
    case 'worked': {
      // The detective, step 5: each applied/tried advice card against the check it registered (didwork.ts).
      // New-check cards (codeburn's checks, our newer rules) re-run those checks over the days since each started.
      const recheck = new Map<number, Finding[]>();
      for (const c of loadBoard().cards.filter((x) => measurable(x) && isNewCheck(x.advice!))) {
        const days = newCheckDays(Date.parse(c.advice!.since ?? c.approvedAt ?? c.updatedAt), now.getTime());
        if (days >= 7 && !recheck.has(days)) recheck.set(days, (await detectFull({ days, now })).findings);
      }
      const cards = updateBoard((b) => checkWorked(b, now, { recheck }));
      const { proof, total } = savedSoFar(cards, now, { on: nudgeInstalled() || loadNudges().length > 0 });
      if (values.share) {
        // A summary to paste on the tester issue: counts, tokens and dates; no project, skill or file names.
        const text = shareText(cards, proof, { version: cliVersion(), now });
        if (!process.stdout.isTTY) return console.log(text);
        return console.log(`${text}\n\nNo project, skill or file names in it. Copy it: chompyy worked --share | pbcopy`);
      }
      if (values.json) return json({ cards: cards.map((c) => ({ id: c.id, title: c.title, rule: c.advice!.rule, lane: c.advice!.lane, ...c.advice!.result })), nudge: proof, total });
      const sum = total ? ['', total.line] : [];
      if (!cards.length && proof) return console.log([...nudgeProofText(proof), ...sum].join('\n'));
      return console.log([workedText(cards, { all: Boolean(values.all) }), ...(proof ? ['', ...nudgeProofText(proof)] : []), ...sum].join('\n'));
    }
    case 'suggest': {
      // A few tasks for a repo, from what it wants to become and what its code shows: suggested cards to approve.
      const repo = gitRoot(resolve(args[0] ?? process.cwd()));
      if (!repo) throw new Error(`${args[0] ?? 'This folder'} isn't in a git repo. chompyy suggest <repo folder>`);
      const config = loadConfig();
      if (!claudeAvailable(config.claudeBin)) throw new Error('Suggesting tasks needs the claude command (Claude Code in Terminal). See TRY.md.');
      if (!values.force && !windowActive(now)) throw new Error('No active 5-hour window: suggesting now would start one. Try again while you use Claude Code, or add --force.');
      const board = loadBoard();
      const existing = board.cards.map((c) => c.title);
      // What you tend to approve (approvals.ts) steers the suggester and ranks what comes back.
      const stats = approvalStats(board);
      const { tasks, dropped } = await suggestTasks(repo, new ClaudeRunner(config.claudeBin), { model: config.suggestModel, cwd: chompyyHome(), existing, approvals: approvalsPrompt(stats) });
      const cards = updateBoard((b) => addSuggested(b, repo, tasks, now, stats));
      if (values.json) return json({ repo, added: cards.map((c) => ({ id: c.id, title: c.title, why: c.why })), dropped });
      return console.log(suggestText(repo, cards, dropped));
    }
    case 'approvals': {
      // Which suggestions you approve: the rate per kind of card, from approvals, drops and expiries.
      const board = loadBoard();
      const ds = decisions(board, loadArchive());
      const stats = featureStats(ds);
      if (values.json) return json({ decisions: ds.length, features: stats });
      return console.log(approvalsText(stats, ds.length));
    }
    case 'hook': {
      // Claude Code's UserPromptSubmit hook. Must never fail loudly or stop a prompt by accident.
      if (args[0] !== 'prompt') return;
      try {
        const out = runHook(await readStdin());
        if (out) console.log(out);
      } catch {
        /* let the prompt through */
      }
      return;
    }
    case 'nudge': {
      const sub = args[0];
      if (sub === 'on' || sub === 'off') return console.log(setNudge(sub === 'on', sub === 'on' ? hookCommand() : undefined));
      // Per project: always stop me here, never stop me (a heads-up only), or learn from what I do (the default).
      if (sub === 'strict' || sub === 'quiet' || sub === 'learn') return console.log(setProjectMode(sub, resolve(args[1] ?? process.cwd())));
      if (sub === 'due') {
        // The app asks every minute; each conversation going cold is reported once.
        const due = (nudgeInstalled() ? takeGoingCold(now.getTime()) : []).map((d) => ({ ...d, ...coldWarningText(d) }));
        if (values.json) return json(due);
        return console.log(due.length ? due.map((d) => `${d.title}\n  ${d.body}`).join('\n') : 'Nothing about to go cold.');
      }
      if (values.json) {
        // The menu panel: the trend line, plus did the nudge work (its verdict, from the day it was turned on).
        // Plus the running total: what was counted (stops, re-counted fixes), from the results `worked` last wrote.
        const i = impact();
        const { proof: p, total } = savedSoFar(loadBoard().cards, now, { on: i.on });
        return json({ ...i, ...(p ? { verdict: { verdict: p.result.verdict, line: p.result.line, dueAt: p.result.dueAt } } : {}), ...(total ? { total: { tokens: total.tokens, since: total.since, line: total.line } } : {}) });
      }
      return console.log([nudgeText(nudgeInstalled()), impact().line].join('\n'));
    }
    case 'premise': {
      const ends = allWindowEnds(loadSamples(), now.getTime());
      archiveWindowEnds(loadSamples(), now.getTime());
      const p = premise(ends);
      if (values.json) return json({ ...p, windows: ends });
      console.log(premiseText(p).join('\n'));
      return;
    }
    case 'trends': {
      const runs = readRuns();
      const signals = readSignals();
      const lines = trendLines(runs, signals, now);
      console.log(lines.length ? lines.join('\n') : 'Not enough runs yet for trends (needs 3).');
      console.log(tasteEffectLine(tasteEffect(runs, signals)));
      console.log(tasteState(now).learning.line);
      return;
    }
    case 'report': {
      const since = values.all ? null : lastReportAt();
      syncTasteFile(now);
      const cards = cardsSince(loadBoard(), since);
      const store = loadStore();
      const signals = readSignals();
      const morning = morningLine(cards, tasteChangesSince(store, since));
      const question = nextQuestion(store, signals);
      // Footer, not header: the header is dropped when no cards ran, and the count should still show.
      const tasteCount = tasteCountLine(learnedCount(readTaste().text, now));
      const footer = [...(tasteCount ? [tasteCount] : []), ...(question ? formatQuestion(question, signals) : []), ...trendLines(readRuns(), signals, now)];
      console.log(formatReport(cards, since, (c) => ({ files: changedFiles(c), questions: questionsOf(c) }), { header: morning ? [morning] : [], footer }));
      markReported(now);
      return;
    }
    case 'recipe': {
      // A kept card as a recipe (the app's recipe card): ingredients, steps, when it was served.
      const card = getCard(loadBoard(), need(args[0], 'chompyy recipe <id>'));
      const r = recipeOf(card);
      if (values.json) return json(r);
      console.log([`Ingredients: ${r.ingredients.join(', ') || 'none found'}`, ...r.steps.map((s, i) => `${i + 1}. ${s}`)].join('\n'));
      return;
    }
    case 'diff': {
      console.log(diffCard(getCard(loadBoard(), need(args[0], 'chompyy diff <id>'))));
      return;
    }
    case 'keep': {
      const id = need(args[0], 'chompyy keep <id>');
      // The clash check reads main too, so it waits behind a Keep that is still changing main.
      withKeepLock(() => {
        const card = getCard(loadBoard(), id);
        if (card.outcome === 'kept') return console.log(t`#${id} is already kept.`);
        const clash = clashOf(card);
        if (clash) {
          // Don't hand the clash to you: Chompyy brings the card onto the new main, checks it, then keeps it (refresh.ts).
          updateBoard((b) => {
            getCard(b, id).keepWhenRefreshed = true;
          });
          startBackground(['refresh', '--clashing'], 'refresh.log');
          console.log(t`#${id} clashes with ${clash.branch} (${clash.files.join(', ')}): other cards were kept since it ran. Chompyy is bringing it up to date and will keep it once its checks pass.`);
          return;
        }
        keepNow(id, now);
      });
      return;
    }
    case 'send': {
      // Kept cards live on your local main only; this opens (or updates) one PR per card. Main itself is never pushed.
      const sent = sendKept(loadBoard().cards);
      // A PR that clashes with GitHub's main goes to Update PR (updatepr.ts) instead of to you.
      if (sent.clashing) startBackground(['update-pr'], 'refresh.log');
      console.log(values.json ? JSON.stringify(sent) : sent.message);
      return;
    }
    case 'update-pr': {
      // A sent card's PR clashes with GitHub's main: merge it in, fit the clash together, check, push the PR branch.
      const id = args[0];
      if (values.start) {
        // The app's button: the agent can take minutes, so it runs on its own and the card shows how it went.
        const clashes = clashingPrs(loadBoard().cards).filter((c) => !id || c.card.id === id);
        startBackground(['update-pr', ...(id ? [id] : [])], 'refresh.log');
        const pr = clashes.length === 1 ? clashes[0]!.card.pr!.number : null;
        console.log(pr !== null ? t`Updating PR #${pr}: Chompyy fits it together with main, runs the checks, then pushes.` : t`Updating the PRs that clash with main: Chompyy fits them together, runs the checks, then pushes.`);
        return;
      }
      const config = loadConfig();
      const deps = refreshDeps(config, freshQuota);
      await freshQuota();
      const ran = await withRefreshLock(async () => {
        if (id) await updatePr(id, deps, { asked: true });
        else await updateClashingPrs(deps);
      });
      if (!ran) console.log('A refresh is already running; it will go round again to include this.');
      return;
    }
    case 'refresh': {
      const config = loadConfig();
      const deps = refreshDeps(config, freshQuota);
      await freshQuota();
      const ran = await withRefreshLock(async () => {
        if (args[0]) await refreshCard(args[0], deps);
        else await refreshClashing(deps);
      });
      if (!ran) console.log('A refresh is already running; it will go round again to include this.');
      return;
    }
    case 'undo': {
      const id = need(args[0], 'chompyy undo <id>');
      const undone = getCard(loadBoard(), id);
      if (undone.advice && undone.advice.lane !== 'work') return console.log(updateBoard((b) => undoAdvice(getCard(b, id), now)));
      if (undone.outcome === 'kept') {
        // Undo after Keep: off your branch, or a revert PR on GitHub once it's there (unkeep.ts). It moves the
        // branch Keep lands on, so it waits in line with Keeps.
        if (values.plan) return console.log(planUnkeep(undone).line);
        const r = withKeepLock(() => unkeep(undone));
        console.log(values.json ? JSON.stringify({ message: r.message, url: r.url }) : r.message);
        updateBoard((b) => {
          const card = getCard(b, id);
          card.outcome = 'undone';
          card.unkept = { at: now.toISOString(), ...r.unkept };
          card.updatedAt = now.toISOString();
          recordOutcome(card, 'undone', now);
          return card;
        });
        return;
      }
      const files = changedFiles(undone); // read before Undo removes the branch
      console.log(undoCard(undone));
      updateBoard((b) => {
        const card = getCard(b, id);
        if (card.run) card.run.files = files;
        card.outcome = 'undone';
        card.column = 'done';
        card.updatedAt = now.toISOString();
        recordOutcome(card, 'undone', now);
        return card;
      });
      return;
    }
    case 'repeat': {
      const usage = 'chompyy repeat <id> daily|weekly|3d [--day sun] | pause | resume | stop';
      const id = need(args[0], usage);
      const word = need(args[1], usage);
      const card = updateBoard((b) =>
        word === 'pause' || word === 'resume' ? pauseRepeat(b, id, word === 'pause', now) : word === 'stop' ? stopRepeat(b, id, now) : setRepeat(b, id, parseCadence(word, values.day, now), now),
      );
      if (values.json) return json(card.repeat ?? null);
      if (word === 'stop') return console.log(t`#${id} stopped repeating. Its copies stay on the board.`);
      if (word === 'pause') return console.log(t`#${id} paused. Resume: chompyy repeat ${id} resume`);
      return console.log(routinesText(routinesView(loadBoard()).filter((v) => v.id === id)));
    }
    case 'routines': {
      const views = routinesView(loadBoard());
      return values.json ? json(views) : console.log(routinesText(views));
    }
    case 'redo': {
      const id = need(args[0], 'chompyy redo <id>');
      const before = getCard(loadBoard(), id);
      if (before.column !== 'review' && before.column !== 'done') throw new Error(`Card #${id} is in ${before.column}; only cards that ran can be run again.`);
      if (before.run) console.log(undoCard(before));
      const card = updateBoard((b) => {
        const c = getCard(b, id);
        c.column = 'approved';
        c.approvedAt = now.toISOString();
        c.updatedAt = c.approvedAt;
        delete c.run;
        delete c.outcome;
        delete c.unkept;
        return c;
      });
      console.log(t`🔁 #${card.id} back in approved; it runs again from your latest code on the next away run.`);
      return;
    }
    case 'continue': {
      const id = need(args[0], 'chompyy continue <id> ["what is still missing"]');
      const note = args.slice(1).join(' ').trim();
      const before = getCard(loadBoard(), id);
      const prior = { summary: fullOutput(before) ?? before.run?.summary, files: before.run?.files ?? changedFiles(before) };
      const card = updateBoard((b) => continueCard(b, id, note, now, prior));
      console.log(`🔁 #${card.id} back in approved as cycle ${cycleOf(card)}; the next away run gets what cycle ${cycleOf(card) - 1} did${note ? ' and your note' : ''}.`);
      return;
    }
    case 'rate': {
      const usage = 'chompyy rate <id> <1-5> ["optional reason"]';
      const id = need(args[0], usage);
      const score = Number(need(args[1], usage));
      const reason = args.slice(2).join(' ').trim() || undefined;
      const toFive = (values['to-five'] ?? []).map((t) => t.trim()).filter(Boolean);
      const card = updateBoard((b) => rateCard(b, id, score, reason, now, toFive));
      console.log(`⭐ #${card.id} rated ${score}/5${reason ? ` ("${reason}")` : ''}. Saved to signals.jsonl${card.column === 'review' ? '; keep or undo it when you’re ready' : ''}.`);
      return;
    }
    case 'taste': {
      const sub = args[0];
      const removed = syncTasteFile(now);
      if (removed.length) console.log(`Retired ${removed.join(', ')}: you removed ${removed.length === 1 ? 'it' : 'them'} from taste.md.\n`);
      if (sub === 'list') {
        if (values.json) return json(loadStore());
        return console.log(formatPrefs(loadStore(), readSignals()));
      }
      if (sub === 'why') return console.log(formatWhy(getPref(loadStore(), need(args[1], 'chompyy taste why <id>')), readSignals()));
      if (sub === 'yes' || sub === 'not-now' || sub === 'never') {
        const p = answerPreference(need(args[1], `chompyy taste ${sub} <id>`), sub as Answer, now);
        const said = { yes: `✓ Added to taste.md: "${p.text}". Agents follow it from now on.`, 'not-now': `Okay, not now. Chompyy asks again only when there's more evidence.`, never: `🔕 Won't ask about "${p.text}" again.` };
        return console.log(said[sub as Answer]);
      }
      if (sub === 'retire') {
        const p = retirePreference(need(args[1], 'chompyy taste retire <id>'), now);
        return console.log(`Retired ${p.id}: "${p.text}". It's kept in \`chompyy taste list\` with the reason.`);
      }
      if (sub === 'agents') {
        const usage = 'chompyy taste agents <project> <file>';
        const project = need(args[1], usage);
        const file = resolve(need(args[2], usage));
        const rules = tasteRulesForProject(project);
        if (!rules) throw new Error(`Add a rule under "## Everywhere" or "## ${project}" in taste.md first: no rules to copy. Nothing changed.`);
        const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
        const after = renderAgentsBlock(before, rules);
        if (after === before) return console.log(`Nothing to do: ${file} already has these rules.`);
        writeFileSync(file, after);
        const n = rules.split('\n').filter((l) => !l.startsWith('## ') && l.trim()).length;
        return console.log(`Wrote ${n} rule${n === 1 ? '' : 's'} for ${project} to ${file}. Text outside the chompyy:taste block is unchanged.`);
      }
      if (sub === 'daytime') {
        const how = args[1];
        if (how === 'on' || how === 'off') {
          if (how === 'on') syncTasteFile(now);
          return console.log(setDaytime(how === 'on'));
        }
        if (how) throw new Error('Usage: chompyy taste daytime [on|off]');
        const st = daytimeState();
        return console.log(st.on ? `On: Claude Code loads your rules from ${daytimeFile()} at every session start. Turn off: chompyy taste daytime off` : 'Off: only away runs use your taste. Turn on: chompyy taste daytime on');
      }
      if (sub) throw new Error('Usage: chompyy taste [list | why <id> | yes|not-now|never <id> | retire <id> | agents <project> <file> | daytime [on|off]]');
      const { path, text, created } = readTaste();
      if (created) console.log(`(created ${path})\n`);
      console.log(text);
      return;
    }
    case undefined:
    case 'help':
      console.log(HELP);
      return;
    default:
      throw new Error(`Unknown command "${command}". Run \`chompyy help\`.`);
  }
}

main(process.argv.slice(2)).catch((err) => {
  logError(process.argv[2], err);
  console.error(`chompyy: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
