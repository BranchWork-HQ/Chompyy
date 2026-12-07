// `chompyy settings`: the few settings people change, in one place (the Mac app's Settings window reads and writes
// these). Everything else stays in ~/.chompyy/config.json.
import { LANGUAGES, setConfig, type Config, type Language } from './config.js';
import { agentInstalled, installAgent, parseClock } from './triggers.js';
import { t } from './t.js';

/** Models an overnight run can use; "default" = Claude Code's own default. */
export const RUN_MODELS = ['default', 'haiku', 'sonnet', 'opus'] as const;

export interface Settings {
  language: Language | null;
  languages: Record<string, string>;
  bedtime: string | null;
  runModel: string;
  keepFreePct: number;
}

export function settingsView(c: Config): Settings {
  return {
    language: c.language,
    languages: { ...LANGUAGES },
    bedtime: c.bedtime,
    runModel: c.runModel ?? 'default',
    keepFreePct: c.min5hLeftPct,
  };
}

export const SETTINGS_USAGE = 'chompyy settings language <en|zh-Hant|system> | bedtime <23:30|off> | run-model <default|haiku|sonnet|opus> | keep-free <0-50>';

/** Change one setting; returns the line to show. Throws with the usage when the key or value is wrong. */
export function changeSetting(key: string, value: string | undefined): string {
  if (value === undefined) throw new Error(`Usage: ${SETTINGS_USAGE}`);
  switch (key) {
    case 'language': {
      if (value === 'system') {
        setConfig('language', null);
        return t`Language: English.`;
      }
      if (!(value in LANGUAGES)) throw new Error(`Pick one of: ${Object.keys(LANGUAGES).join(', ')}, system`);
      setConfig('language', value as Language);
      return t`Language: ${LANGUAGES[value as Language]}.`;
    }
    case 'bedtime': {
      if (value === 'off') {
        setConfig('bedtime', null);
        return t`Bedtime off: nothing runs at night.`;
      }
      parseClock(value);
      setConfig('bedtime', value);
      // A bedtime does nothing without the 5-minute check that starts the run.
      if (!agentInstalled()) installAgent();
      return t`Bedtime ${value}: approved cards run then.`;
    }
    case 'run-model': {
      if (!(RUN_MODELS as readonly string[]).includes(value)) throw new Error(`Pick one of: ${RUN_MODELS.join(', ')}`);
      setConfig('runModel', value === 'default' ? null : value);
      return value === 'default' ? t`Overnight runs use Claude Code's default model.` : t`Overnight runs use ${value}.`;
    }
    case 'keep-free': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > 50) throw new Error('Pick a whole number from 0 to 50.');
      setConfig('min5hLeftPct', n);
      return t`A card won't start with less than ${n}% of the 5-hour window left.`;
    }
    default:
      throw new Error(`Usage: ${SETTINGS_USAGE}`);
  }
}

export function settingsText(s: Settings): string {
  return [
    `language     ${s.language ? LANGUAGES[s.language] : 'English'}`,
    `bedtime      ${s.bedtime ?? 'off'}`,
    `run model    ${s.runModel}`,
    `keep free    ${s.keepFreePct}% of the 5-hour window`,
    `Change one: ${SETTINGS_USAGE}`,
  ].join('\n');
}

