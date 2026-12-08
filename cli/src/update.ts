// "Chompyy 0.9.0 is out": npm never updates a global install by itself and the app had no check, so testers stayed on
// the version they first installed. Once a day this asks npm for the latest version (one small request; it sends
// nothing about you) and remembers the answer, for `chompyy status` and the app's notice. `chompyy update` installs it.
import { homePath, readJson, writeJson } from './home.js';
import { cliVersion, isNewer } from './macapp.js';

const LATEST_URL = 'https://registry.npmjs.org/chompyy/latest';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface UpdateState {
  /** When npm was last asked. */
  checkedAt: string | null;
  /** The newest version npm had then. */
  latest: string | null;
}

export interface UpdateInfo {
  current: string;
  latest: string | null;
  /** True when `latest` is newer than the running version. */
  newer: boolean;
  checkedAt: string | null;
}

const statePath = () => homePath('update.json');
export const loadUpdateState = (): UpdateState => readJson<UpdateState>(statePath(), { checkedAt: null, latest: null });

export function updateInfo(state: UpdateState, current = cliVersion()): UpdateInfo {
  return { current, latest: state.latest, newer: !!state.latest && isNewer(state.latest, current), checkedAt: state.checkedAt };
}

/** The newest version on npm, or null when npm can't be reached in time. */
export async function fetchLatest(fetchFn: typeof fetch = fetch, timeoutMs = 3000): Promise<string | null> {
  try {
    const res = await fetchFn(LATEST_URL, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const v = ((await res.json()) as { version?: unknown }).version;
    return typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** Ask npm at most once a day (`force` asks now); returns what is known. Never throws. */
export async function checkForUpdate(opts: { now?: Date; force?: boolean; enabled?: boolean; fetchFn?: typeof fetch; timeoutMs?: number } = {}): Promise<UpdateInfo> {
  const state = loadUpdateState();
  if (opts.enabled === false) return updateInfo({ checkedAt: state.checkedAt, latest: null });
  const now = opts.now ?? new Date();
  const fresh = state.checkedAt && now.getTime() - Date.parse(state.checkedAt) < DAY_MS;
  if (fresh && !opts.force) return updateInfo(state);
  const latest = await fetchLatest(opts.fetchFn, opts.timeoutMs);
  // A failed request still counts as a check, so a machine offline doesn't ask on every status.
  const next: UpdateState = { checkedAt: now.toISOString(), latest: latest ?? state.latest };
  writeJson(statePath(), next);
  return updateInfo(next);
}

/** The status line, or '' when up to date. */
export function updateLine(info: UpdateInfo): string {
  return info.newer ? `${info.latest} is out (you have ${info.current}): chompyy update` : '';
}

/** Was this CLI installed with npm (a global node_modules/chompyy), so npm should update it? */
export function installedWithNpm(script = process.argv[1] ?? ''): boolean {
  return /[\\/]node_modules[\\/]chompyy[\\/]/.test(script);
}
