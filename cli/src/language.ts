// The language you picked (`chompyy settings language`) for what the models write that a person reads: blueprints,
// card titles, suggested tasks, cold-start proposals and pictures. Away runs, the nightly read and taste distilling
// stay in English: they write code and rules for agents, not words for you.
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
