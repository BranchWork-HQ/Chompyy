// When you use Claude: tokens by weekday × hour over the last 4 weeks (codeburn's Punchcard idea, MIT), and the
// longest quiet stretch, which is when Chompyy could run approved cards without getting in your way.
import type { UsageRow } from './usage.js';

export interface Punchcard {
  /** 7 rows (Monday first) × 24 hours, local time: tokens. */
  grid: number[][];
  /** The longest run of hours (≥ 4) where you barely use Claude on any day, as local hours [from, to). */
  quiet: { from: number; to: number; hours: number } | null;
  weeks: number;
}

const tokens = (r: UsageRow) => r.input + r.output + r.cacheRead + r.cacheWrite5m + r.cacheWrite1h;

export function punchcard(rows: UsageRow[], now: Date, weeks = 4): Punchcard {
  const from = now.getTime() - weeks * 7 * 86_400_000;
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const r of rows) {
    const t = Date.parse(r.at);
    if (!(t >= from && t <= now.getTime())) continue;
    const d = new Date(t);
    grid[(d.getDay() + 6) % 7]![d.getHours()]! += tokens(r);
  }
  return { grid, quiet: quietStretch(grid), weeks };
}

/** Quiet = under 5% of your busiest hour, summed over the week. Wraps past midnight (e.g. 01:00–08:00). */
export function quietStretch(grid: number[][]): Punchcard['quiet'] {
  const byHour = Array.from({ length: 24 }, (_, h) => grid.reduce((a, day) => a + day[h]!, 0));
  const peak = Math.max(...byHour);
  if (peak <= 0) return null;
  const quiet = byHour.map((x) => x <= peak * 0.05);
  if (quiet.every(Boolean)) return null;
  let best = { from: 0, len: 0 };
  // Start right after a busy hour so a stretch is never split by midnight.
  const start = quiet.findIndex((q) => !q);
  for (let i = 0, run = 0, runFrom = 0; i < 24; i++) {
    const h = (start + 1 + i) % 24;
    if (quiet[h]) {
      if (!run) runFrom = h;
      run += 1;
      if (run > best.len) best = { from: runFrom, len: run };
    } else run = 0;
  }
  return best.len >= 4 ? { from: best.from, to: (best.from + best.len) % 24, hours: best.len } : null;
}
