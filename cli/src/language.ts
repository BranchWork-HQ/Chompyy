// The language you picked (`chompyy settings language`) for what the models write that a person reads: blueprints,
// card titles, suggested tasks, cold-start proposals and pictures. Away runs write code in the repo's own language,
// but their questions, summary and recipe in yours. The nightly read and taste distilling stay in English: they write
// rules for agents, not words for you.
import { LANGUAGES, loadConfig, type Language } from './config.js';

/** The note added to a prompt; empty for English. Code parses headings and JSON keys, so those stay as they are. */
export function languageNote(language: Language | null): string {
  if (!language || language === 'en') return '';
  const name = language === 'zh-Hant' ? 'Traditional Chinese (繁體中文, as used in Taiwan)' : LANGUAGES[language];
  return (
    `\n\nWrite every word a person reads in ${name}. Keep these exactly as they are, in English: markdown headings ` +
    'that start with ##, JSON keys, code, file names, commands, and names of tools and products.'
  );
}

/** A prompt with the language note for the language in config.json. */
export function inYourLanguage(prompt: string): string {
  return prompt + languageNote(loadConfig().language);
}

/** The away-run rule for the words the user reads after a run; empty for English. Code parses the markers, so they stay. */
export function awayLanguageRule(language: Language | null): string {
  if (!language || language === 'en') return '';
  const name = language === 'zh-Hant' ? 'Traditional Chinese (繁體中文, as used in Taiwan)' : LANGUAGES[language];
  return (
    `\n7. The user reads ${name}. Write what they read after the run in it: QUESTIONS.md (each question, its why and\n` +
    '   its options), your closing summary, the RECIPE lines and the words after CHECKS:. Keep these markers exactly\n' +
    '   as they are, in English: "## ", "Options:", "(Recommended)", "RECIPE:", "CHECKS: passed", "CHECKS: failed",\n' +
    '   "CHECKS: not run". Keep names, commands and file paths as they are. Rule 5 still decides the code\'s language.'
  );
}
