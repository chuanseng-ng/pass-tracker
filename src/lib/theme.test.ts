// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { THEME_COLOR, THEME_KEY, applyTheme, readThemeChoice, resolveTheme, saveThemeChoice } from './theme';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

function themeColor(): string | null | undefined {
  return document.querySelector('meta[name="theme-color"]')?.getAttribute('content');
}

beforeEach(() => {
  delete document.documentElement.dataset.theme;
  document.head.innerHTML = '<meta name="theme-color" content="#eceeed">';
});

describe('readThemeChoice', () => {
  it('defaults to following the system', () => {
    expect(readThemeChoice(memoryStorage())).toBe('system');
  });

  it('returns a saved light or dark choice', () => {
    expect(readThemeChoice(memoryStorage({ [THEME_KEY]: 'dark' }))).toBe('dark');
    expect(readThemeChoice(memoryStorage({ [THEME_KEY]: 'light' }))).toBe('light');
  });

  it('ignores anything else that was saved', () => {
    expect(readThemeChoice(memoryStorage({ [THEME_KEY]: 'purple' }))).toBe('system');
    expect(readThemeChoice(memoryStorage({ [THEME_KEY]: '' }))).toBe('system');
  });

  it('falls back to the system when storage is unavailable or throws', () => {
    expect(readThemeChoice(undefined)).toBe('system');
    expect(
      readThemeChoice({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBe('system');
  });
});

describe('saveThemeChoice', () => {
  it('saves light and dark, and round-trips through readThemeChoice', () => {
    const storage = memoryStorage();
    saveThemeChoice('dark', storage);
    expect(storage.getItem(THEME_KEY)).toBe('dark');
    expect(readThemeChoice(storage)).toBe('dark');
    saveThemeChoice('light', storage);
    expect(readThemeChoice(storage)).toBe('light');
  });

  it('clears the saved value for "system"', () => {
    const storage = memoryStorage({ [THEME_KEY]: 'dark' });
    saveThemeChoice('system', storage);
    expect(storage.getItem(THEME_KEY)).toBeNull();
  });

  it('does not throw when storage refuses the write', () => {
    const blocked = {
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => saveThemeChoice('dark', blocked)).not.toThrow();
    expect(() => saveThemeChoice('system', blocked)).not.toThrow();
  });
});

describe('resolveTheme', () => {
  it('follows the system only for "system"', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('applyTheme', () => {
  it('marks the page for an explicit choice, whatever the system says', () => {
    expect(applyTheme('dark', document, false)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(themeColor()).toBe(THEME_COLOR.dark);

    expect(applyTheme('light', document, true)).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(themeColor()).toBe(THEME_COLOR.light);
  });

  it('removes the mark for "system" so the stylesheet follows the device', () => {
    applyTheme('dark', document, false);
    expect(applyTheme('system', document, true)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(themeColor()).toBe(THEME_COLOR.dark);

    expect(applyTheme('system', document, false)).toBe('light');
    expect(themeColor()).toBe(THEME_COLOR.light);
  });

  it('copes with a page that has no theme-color tag', () => {
    document.head.innerHTML = '';
    expect(() => applyTheme('dark', document, false)).not.toThrow();
  });
});

describe('stylesheet and page', () => {
  // Tests run from the repository root.
  const css = readFileSync('src/styles.css', 'utf8');
  const html = readFileSync('index.html', 'utf8');

  function block(selector: string): string {
    const start = css.indexOf(selector);
    expect(start, `${selector} not found in styles.css`).toBeGreaterThanOrEqual(0);
    return css.slice(start, css.indexOf('}', start));
  }
  const tokens = (text: string) => [...text.matchAll(/(--[a-z-]+):\s*#/g)].map((m) => m[1]).sort();

  it('defines every colour token in both dark blocks', () => {
    const light = tokens(block(':root {'));
    expect(light.length).toBeGreaterThan(10);
    expect(tokens(block(":root[data-theme='dark'] {"))).toEqual(light);
    expect(tokens(block(":root:not([data-theme='light']) {"))).toEqual(light);
  });

  it('keeps the toolbar colours in step with --ground', () => {
    expect(block(':root {')).toContain(`--ground: ${THEME_COLOR.light};`);
    expect(block(":root[data-theme='dark'] {")).toContain(`--ground: ${THEME_COLOR.dark};`);
  });

  it('applies the saved choice in index.html using the same storage key', () => {
    expect(html).toContain(`'${THEME_KEY}'`);
  });
});
