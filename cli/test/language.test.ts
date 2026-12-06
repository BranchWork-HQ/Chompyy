import { describe, expect, it } from 'vitest';
import { setConfig } from '../src/config.js';
import { inYourLanguage, languageNote } from '../src/language.js';
import { useTempHome } from './helpers.js';

describe('language note', () => {
  useTempHome();

  it('adds nothing for English, so prompts stay exactly as they were', () => {
    expect(languageNote(null)).toBe('');
    expect(languageNote('en')).toBe('');
    expect(inYourLanguage('Draft a blueprint.')).toBe('Draft a blueprint.');
  });

  it('asks for Traditional Chinese and keeps what code parses in English', () => {
    setConfig('language', 'zh-Hant');
    const p = inYourLanguage('Draft a blueprint.');
    expect(p.startsWith('Draft a blueprint.')).toBe(true);
    expect(p).toContain('Traditional Chinese (繁體中文');
    expect(p).toContain('headings that start with ##');
    expect(p).toContain('JSON keys');
  });
});
