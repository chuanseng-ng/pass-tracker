import { describe, expect, it } from 'vitest';
import {
  MAX_RECENT_GROUPS,
  RECENT_GROUPS_KEY,
  forgetGroup,
  parseGroupLink,
  readRecentGroups,
  rememberGroup,
} from './recentGroups';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute));

describe('readRecentGroups', () => {
  it('is empty when nothing is saved', () => {
    expect(readRecentGroups(memoryStorage())).toEqual([]);
    expect(readRecentGroups(undefined)).toEqual([]);
  });

  it('is empty when the saved value is not valid JSON or not a list', () => {
    expect(readRecentGroups(memoryStorage({ [RECENT_GROUPS_KEY]: 'not json' }))).toEqual([]);
    expect(readRecentGroups(memoryStorage({ [RECENT_GROUPS_KEY]: '{"token":"x"}' }))).toEqual([]);
  });

  it('drops malformed entries and keeps the good ones', () => {
    const saved = JSON.stringify([
      { token: TOKEN_A, name: 'Good', openedAt: '2026-01-01T00:00:00.000Z' },
      { token: '', name: 'Empty token', openedAt: '2026-01-02T00:00:00.000Z' },
      { name: 'No token', openedAt: '2026-01-02T00:00:00.000Z' },
      null,
      'text',
    ]);
    expect(readRecentGroups(memoryStorage({ [RECENT_GROUPS_KEY]: saved })).map((g) => g.name)).toEqual(['Good']);
  });

  it('survives storage that throws', () => {
    expect(
      readRecentGroups({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toEqual([]);
  });
});

describe('rememberGroup', () => {
  it('lists the most recently opened group first', () => {
    const storage = memoryStorage();
    rememberGroup({ token: TOKEN_A, name: 'First' }, storage, at(1));
    rememberGroup({ token: TOKEN_B, name: 'Second' }, storage, at(2));
    expect(readRecentGroups(storage).map((g) => g.name)).toEqual(['Second', 'First']);
  });

  it('moves a group back to the top when it is opened again, without duplicating it', () => {
    const storage = memoryStorage();
    rememberGroup({ token: TOKEN_A, name: 'First' }, storage, at(1));
    rememberGroup({ token: TOKEN_B, name: 'Second' }, storage, at(2));
    rememberGroup({ token: TOKEN_A, name: 'First' }, storage, at(3));
    expect(readRecentGroups(storage).map((g) => g.token)).toEqual([TOKEN_A, TOKEN_B]);
  });

  it('picks up a renamed group', () => {
    const storage = memoryStorage();
    rememberGroup({ token: TOKEN_A, name: 'Old name' }, storage, at(1));
    rememberGroup({ token: TOKEN_A, name: 'New name' }, storage, at(2));
    expect(readRecentGroups(storage)).toEqual([{ token: TOKEN_A, name: 'New name', openedAt: at(2).toISOString() }]);
  });

  it('keeps only the newest few', () => {
    const storage = memoryStorage();
    for (let i = 0; i < MAX_RECENT_GROUPS + 3; i += 1) {
      rememberGroup({ token: `token-number-${String(i).padStart(4, '0')}`, name: `Group ${i}` }, storage, at(i));
    }
    const groups = readRecentGroups(storage);
    expect(groups).toHaveLength(MAX_RECENT_GROUPS);
    expect(groups[0].name).toBe(`Group ${MAX_RECENT_GROUPS + 2}`);
  });

  it('ignores an empty token and does not throw when storage refuses the write', () => {
    const storage = memoryStorage();
    rememberGroup({ token: '', name: 'Nothing' }, storage, at(1));
    expect(readRecentGroups(storage)).toEqual([]);
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => rememberGroup({ token: TOKEN_A, name: 'First' }, blocked, at(1))).not.toThrow();
  });
});

describe('forgetGroup', () => {
  it('removes only that group', () => {
    const storage = memoryStorage();
    rememberGroup({ token: TOKEN_A, name: 'First' }, storage, at(1));
    rememberGroup({ token: TOKEN_B, name: 'Second' }, storage, at(2));
    forgetGroup(TOKEN_B, storage);
    expect(readRecentGroups(storage).map((g) => g.name)).toEqual(['First']);
  });

  it('does nothing for a group that was never remembered', () => {
    const storage = memoryStorage();
    rememberGroup({ token: TOKEN_A, name: 'First' }, storage, at(1));
    forgetGroup(TOKEN_B, storage);
    expect(readRecentGroups(storage)).toHaveLength(1);
  });
});

describe('parseGroupLink', () => {
  it('reads the token from a full group link', () => {
    expect(parseGroupLink(`https://passes.example.com/g/${TOKEN_A}`)).toBe(TOKEN_A);
    expect(parseGroupLink(`  https://passes.example.com/g/${TOKEN_A}  `)).toBe(TOKEN_A);
  });

  it('reads the token from a link to a screen inside the group', () => {
    expect(parseGroupLink(`https://passes.example.com/g/${TOKEN_A}/history`)).toBe(TOKEN_A);
    expect(parseGroupLink(`https://passes.example.com/g/${TOKEN_A}?x=1`)).toBe(TOKEN_A);
    expect(parseGroupLink(`/g/${TOKEN_A}/settings#top`)).toBe(TOKEN_A);
  });

  it('accepts the bare token', () => {
    expect(parseGroupLink(TOKEN_A)).toBe(TOKEN_A);
  });

  it('rejects anything that is not a group link', () => {
    expect(parseGroupLink('')).toBeNull();
    expect(parseGroupLink('hello there')).toBeNull();
    expect(parseGroupLink('https://passes.example.com/')).toBeNull();
    expect(parseGroupLink('https://passes.example.com/g/short')).toBeNull();
    expect(parseGroupLink('short')).toBeNull();
  });
});
