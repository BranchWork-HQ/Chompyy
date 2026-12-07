import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { changeSetting, settingsText, settingsView } from '../src/settings.js';
import { useTempHome } from './helpers.js';

describe('settings', () => {
  useTempHome();

  it('shows the defaults: English, no bedtime, the default model, 10% kept free', () => {
    expect(settingsView(loadConfig())).toMatchObject({ language: null, bedtime: null, runModel: 'default', keepFreePct: 10 });
    expect(settingsText(settingsView(loadConfig()))).toContain('language     English');
  });

  it('changes language, model and keep-free, and goes back to the defaults', () => {
    expect(changeSetting('language', 'zh-Hant')).toBe('語言：繁體中文。');
    expect(changeSetting('run-model', 'sonnet')).toBe('晚上用 sonnet。'); // in the language just picked
    expect(changeSetting('keep-free', '20')).toContain('20%');
    expect(settingsView(loadConfig())).toMatchObject({ language: 'zh-Hant', runModel: 'sonnet', keepFreePct: 20 });
    changeSetting('language', 'system');
    changeSetting('run-model', 'default');
    expect(loadConfig()).toMatchObject({ language: null, runModel: null });
  });

  it('turns bedtime off', () => {
    expect(changeSetting('bedtime', 'off')).toContain('off');
    expect(loadConfig().bedtime).toBeNull();
  });

  it('refuses unknown keys and values without changing anything', () => {
    expect(() => changeSetting('language', 'fr')).toThrow('Pick one of: en, zh-Hant, system');
    expect(() => changeSetting('run-model', 'gpt')).toThrow('Pick one of');
    expect(() => changeSetting('keep-free', '70')).toThrow('0 to 50');
    expect(() => changeSetting('bedtime', '25:99')).toThrow();
    expect(() => changeSetting('colour', 'red')).toThrow('Usage');
    expect(() => changeSetting('language', undefined)).toThrow('Usage');
    expect(settingsView(loadConfig())).toMatchObject({ language: null, runModel: 'default', keepFreePct: 10, bedtime: null });
  });
});
