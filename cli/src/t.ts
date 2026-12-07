// The words the CLI sends to a person (toasts in the app, gate reasons, nightcap lines) in the language you picked
// (`chompyy settings language`). Wrap a string in t`…`: the English text is the key, each ${…} becomes {0}, {1}…
// test/t.test.ts finds every t`…` in src/ and fails when one has no translation, so a new string can't ship
// in English only.
import { loadConfig, type Language } from './config.js';
import { ZH_HANT } from './i18n/zh-Hant.js';

const TABLES: Partial<Record<Language, Record<string, string>>> = { 'zh-Hant': ZH_HANT };

let override: Language | null | undefined;
/** Tests: read in this language instead of config.json's (undefined goes back to config.json). */
export function setLanguage(language: Language | null | undefined): void {
  override = language;
}

/** The language words go out in: the test override, else config.json's, else null (English). */
export function currentLanguage(): Language | null {
  if (override !== undefined) return override;
  try {
    return loadConfig().language;
  } catch {
    return null;
  }
}

function table(): Record<string, string> | undefined {
  const language = currentLanguage();
  return language ? TABLES[language] : undefined;
}

/** The key for a template: its text with {0}, {1}… where the values go. */
export function keyOf(strings: readonly string[]): string {
  return strings.reduce((key, part, i) => (i === 0 ? part : `${key}{${i - 1}}${part}`), '');
}

export function t(strings: TemplateStringsArray, ...values: unknown[]): string {
  const translated = table()?.[keyOf(strings)];
  if (translated === undefined) return strings.reduce((out, part, i) => (i === 0 ? part : out + String(values[i - 1]) + part), '');
  return translated.replace(/\{(\d+)\}/g, (_, n: string) => String(values[Number(n)]));
}
