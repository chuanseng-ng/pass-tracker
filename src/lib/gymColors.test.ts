import { describe, expect, it } from 'vitest';
import { GYM_COLORS, assignGymColors, automaticColorFor, gymColorByKey, gymColorVars, isGymColorKey } from './gymColors';

const gyms = (...colors: (string | null | undefined)[]) => colors.map((color, i) => ({ id: `g${i + 1}`, color }));
const keys = (list: { id: string; color?: string | null }[]) => list.map((g) => assignGymColors(list).get(g.id)!.key);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('the palette', () => {
  it('has twelve colours with distinct keys, names and values', () => {
    expect(GYM_COLORS).toHaveLength(12);
    for (const field of ['key', 'name', 'light', 'dark'] as const) {
      expect(new Set(GYM_COLORS.map((c) => c[field].toLowerCase())).size, field).toBe(12);
    }
  });

  it('uses short lowercase keys, as the database check expects', () => {
    for (const c of GYM_COLORS) expect(c.key).toMatch(/^[a-z]{3,10}$/);
  });

  it('pairs every colour with text that reaches 4.5:1 on it, in both themes', () => {
    for (const c of GYM_COLORS) {
      expect(contrast(c.light, c.onLight), `${c.name} light`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.dark, c.onDark), `${c.name} dark`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the dark-theme colours clear of the dark card (3:1 for shapes)', () => {
    for (const c of GYM_COLORS) expect(contrast(c.dark, '#1F2326'), c.name).toBeGreaterThanOrEqual(3);
  });

  it('looks colours up by key', () => {
    expect(gymColorByKey('teal')?.name).toBe('Teal');
    expect(gymColorByKey('nope')).toBeUndefined();
    expect(gymColorByKey(null)).toBeUndefined();
    expect(isGymColorKey('blue')).toBe(true);
    expect(isGymColorKey('Blue')).toBe(false);
    expect(isGymColorKey(null)).toBe(false);
  });
});

describe('assignGymColors', () => {
  it('gives automatic gyms the palette colours in order', () => {
    expect(keys(gyms(null, null, null))).toEqual(['blue', 'orange', 'green']);
  });

  it('treats a missing colour like null (rows saved before colours existed)', () => {
    expect(keys(gyms(undefined, undefined))).toEqual(['blue', 'orange']);
  });

  it('keeps a chosen colour', () => {
    expect(keys(gyms(null, 'teal', null))).toEqual(['blue', 'teal', 'orange']);
  });

  it('never hands an automatic gym a colour chosen for another gym, even a later one', () => {
    expect(keys(gyms(null, null, 'blue', 'orange'))).toEqual(['green', 'magenta', 'blue', 'orange']);
  });

  it('gives twelve automatic gyms twelve different colours', () => {
    const assigned = keys(gyms(...Array<null>(12).fill(null)));
    expect(new Set(assigned).size).toBe(12);
    expect(assigned).toEqual(GYM_COLORS.map((c) => c.key));
  });

  it('gives twelve gyms different colours when some are chosen', () => {
    const list = gyms(null, 'brown', null, null, 'blue', null, null, null, null, 'yellow', null, null);
    expect(new Set(keys(list)).size).toBe(12);
  });

  it('wraps round the palette after twelve', () => {
    const assigned = keys(gyms(...Array<null>(26).fill(null)));
    expect(assigned.slice(12, 24)).toEqual(GYM_COLORS.map((c) => c.key));
    expect(assigned.slice(24)).toEqual(['blue', 'orange']);
  });

  it('lets two gyms share a colour when both chose it', () => {
    expect(keys(gyms('red', 'red', null))).toEqual(['red', 'red', 'blue']);
  });

  it('falls back to automatic for a value that is not in the palette', () => {
    expect(keys(gyms('chartreuse', null))).toEqual(['blue', 'orange']);
  });

  it('is deterministic and does not change its input', () => {
    const list = gyms(null, 'green', null, null);
    const frozen = JSON.stringify(list);
    expect(keys(list)).toEqual(keys(list));
    expect([...assignGymColors(list)]).toEqual([...assignGymColors(JSON.parse(frozen) as typeof list)]);
    expect(JSON.stringify(list)).toBe(frozen);
  });

  it('returns an empty map for no gyms', () => {
    expect(assignGymColors([]).size).toBe(0);
  });
});

describe('automaticColorFor', () => {
  it('says what a new gym would get', () => {
    expect(automaticColorFor(gyms(null, null), undefined).key).toBe('green');
    expect(automaticColorFor([], undefined).key).toBe('blue');
  });

  it('says what an existing gym would get if its own choice were cleared', () => {
    const list = gyms(null, 'teal', null);
    expect(automaticColorFor(list, 'g2').key).toBe('orange');
    expect(automaticColorFor(list, 'g1').key).toBe('blue');
  });
});

describe('gymColorVars', () => {
  it('carries both theme values', () => {
    expect(gymColorVars(GYM_COLORS[0])).toEqual({
      '--gym-l': '#2F6FDE',
      '--on-gym-l': '#FFFFFF',
      '--gym-d': '#5B8DEF',
      '--on-gym-d': '#15181A',
    });
  });
});
