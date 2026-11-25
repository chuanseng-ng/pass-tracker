/**
 * Light / dark appearance.
 *
 * The choice is per device, like "Viewing as": it lives in this browser's
 * localStorage and never goes to the server. "system" follows the phone or
 * computer setting and is the default.
 *
 * How it reaches the page: `system` leaves <html> alone and the stylesheet's
 * `prefers-color-scheme` rule decides; `light` / `dark` set
 * <html data-theme="..."> which the stylesheet lets win. index.html sets the
 * same attribute before first paint so a saved choice does not flash.
 */

export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_KEY = 'pass-tracker:theme';

export const THEME_OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** Browser toolbar colour; matches --ground in styles.css for each theme. */
export const THEME_COLOR: Record<ResolvedTheme, string> = { light: '#f4f5f2', dark: '#121613' };

const DARK_QUERY = '(prefers-color-scheme: dark)';

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem' | 'removeItem'>;

function defaultStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined; // storage blocked, e.g. some private windows
  }
}

/** The saved choice, or "system" when nothing valid is saved. */
export function readThemeChoice(storage: ReadStorage | undefined = defaultStorage()): ThemeChoice {
  try {
    const saved = storage?.getItem(THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

/** Remembers the choice on this device. "system" clears the saved value. */
export function saveThemeChoice(choice: ThemeChoice, storage: WriteStorage | undefined = defaultStorage()): void {
  try {
    if (choice === 'system') storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, choice);
  } catch {
    // Not being able to remember the choice is not worth an error message.
  }
}

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ResolvedTheme {
  if (choice === 'system') return prefersDark ? 'dark' : 'light';
  return choice;
}

/** Puts the choice on the page and returns the theme now showing. */
export function applyTheme(choice: ThemeChoice, doc: Document = document, prefersDark: boolean = systemPrefersDark()): ResolvedTheme {
  if (choice === 'system') delete doc.documentElement.dataset.theme;
  else doc.documentElement.dataset.theme = choice;
  const resolved = resolveTheme(choice, prefersDark);
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[resolved]);
  return resolved;
}

/** Applies the saved choice and keeps following the system setting while the choice is "system". */
export function initTheme(): void {
  applyTheme(readThemeChoice());
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  window.matchMedia(DARK_QUERY).addEventListener?.('change', () => applyTheme(readThemeChoice()));
}
