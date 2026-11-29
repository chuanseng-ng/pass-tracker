/**
 * Gym colours.
 *
 * Every gym is shown in one colour from a fixed palette of twelve. A gym's
 * colour is automatic unless someone picks one for it in Settings; the pick
 * is stored on the gym (`gyms.color`, a palette key) so the whole group sees
 * it. Automatic colours are never stored: they are worked out here from the
 * group's gyms in creation order, so every device arrives at the same answer.
 *
 * Pure: no React, no storage.
 */

export interface GymColor {
  /** Stored value: short, lowercase. Must match the check on gyms.color. */
  key: string;
  /** Name read out and shown in the colour picker. */
  name: string;
  /** Colour on the light theme, and the text colour that is readable on it. */
  light: string;
  onLight: string;
  /** The same for the dark theme. */
  dark: string;
  onDark: string;
}

const WHITE = '#FFFFFF';
const INK = '#14171A';
const NIGHT = '#15181A';

/**
 * In the order automatic colours are handed out. Neighbours differ in
 * lightness as well as hue, so they can be told apart without relying on hue
 * alone. src/lib/gymColors.test.ts checks every text colour reaches 4.5:1.
 */
export const GYM_COLORS: readonly GymColor[] = [
  { key: 'blue', name: 'Blue', light: '#2F6FDE', onLight: WHITE, dark: '#5B8DEF', onDark: NIGHT },
  { key: 'orange', name: 'Orange-red', light: '#C2410C', onLight: WHITE, dark: '#F0703A', onDark: NIGHT },
  { key: 'green', name: 'Green', light: '#2E7D32', onLight: WHITE, dark: '#5DBB63', onDark: NIGHT },
  { key: 'magenta', name: 'Magenta', light: '#C2327A', onLight: WHITE, dark: '#F06FAE', onDark: NIGHT },
  { key: 'purple', name: 'Purple', light: '#7A52C7', onLight: WHITE, dark: '#A98BF0', onDark: NIGHT },
  { key: 'teal', name: 'Teal', light: '#0B7A75', onLight: WHITE, dark: '#35C2B8', onDark: NIGHT },
  { key: 'yellow', name: 'Yellow', light: '#E0AC00', onLight: INK, dark: '#F2CC3D', onDark: NIGHT },
  { key: 'slate', name: 'Slate grey', light: '#3F4A52', onLight: WHITE, dark: '#C5CDD3', onDark: NIGHT },
  { key: 'red', name: 'Red', light: '#A3122B', onLight: WHITE, dark: '#E5484D', onDark: NIGHT },
  { key: 'sky', name: 'Sky blue', light: '#38A3DC', onLight: INK, dark: '#7CCBF5', onDark: NIGHT },
  { key: 'lime', name: 'Lime', light: '#7DB81F', onLight: INK, dark: '#B4DE52', onDark: NIGHT },
  { key: 'brown', name: 'Brown', light: '#8A5A2B', onLight: WHITE, dark: '#C99A66', onDark: NIGHT },
];

const BY_KEY = new Map(GYM_COLORS.map((c) => [c.key, c]));

export function isGymColorKey(value: unknown): value is string {
  return typeof value === 'string' && BY_KEY.has(value);
}

/** The palette entry for a stored key, if it is one. */
export function gymColorByKey(key: string | null | undefined): GymColor | undefined {
  return key ? BY_KEY.get(key) : undefined;
}

/**
 * The colour of each gym, by gym id. `gyms` must be in creation order.
 *
 * A gym with a chosen colour keeps it. Every other gym, in order, takes the
 * first palette colour that no chosen colour and no earlier automatic gym is
 * using. Past twelve gyms there is nothing unused, so it takes the first of
 * the colours used least and the palette wraps round evenly.
 */
export function assignGymColors(gyms: readonly { id: string; color?: string | null }[]): Map<string, GymColor> {
  const uses = new Map(GYM_COLORS.map((c) => [c.key, 0]));
  for (const gym of gyms) {
    const chosen = gymColorByKey(gym.color);
    if (chosen) uses.set(chosen.key, uses.get(chosen.key)! + 1);
  }
  const result = new Map<string, GymColor>();
  for (const gym of gyms) {
    let color = gymColorByKey(gym.color);
    if (!color) {
      color = GYM_COLORS.reduce((best, c) => (uses.get(c.key)! < uses.get(best.key)! ? c : best));
      uses.set(color.key, uses.get(color.key)! + 1);
    }
    result.set(gym.id, color);
  }
  return result;
}

/**
 * The colour "Automatic" gives one gym right now: its own choice is ignored,
 * everyone else's stands. `gymId` undefined means a gym about to be added.
 */
export function automaticColorFor(gyms: readonly { id: string; color?: string | null }[], gymId: string | undefined): GymColor {
  const NEW = '\u0000new';
  const list = gymId === undefined ? [...gyms, { id: NEW, color: null }] : gyms.map((g) => (g.id === gymId ? { ...g, color: null } : g));
  return assignGymColors(list).get(gymId ?? NEW) ?? GYM_COLORS[0];
}

/**
 * Inline custom properties carrying both theme values of a colour. Elements
 * with the class `gymc` turn them into --gym / --on-gym for the theme showing
 * (see styles.css), so the palette lives only in this file.
 */
export function gymColorVars(color: GymColor): Record<string, string> {
  return { '--gym-l': color.light, '--on-gym-l': color.onLight, '--gym-d': color.dark, '--on-gym-d': color.onDark };
}
