/**
 * Groups this device has opened.
 *
 * An installed app (home-screen icon) always starts at "/", not at the group
 * link, so the device has to remember which group to go back to. The list
 * lives in this browser's localStorage only and never goes to the server.
 * It holds the group link token, which is the key to the group, so it is as
 * sensitive as the link in the browser's own history.
 */

export interface RecentGroup {
  token: string;
  name: string;
  /** ISO timestamp of the last time this device opened the group. */
  openedAt: string;
}

export const RECENT_GROUPS_KEY = 'pass-tracker:groups';
export const MAX_RECENT_GROUPS = 8;

type ReadStorage = Pick<Storage, 'getItem'>;
type ReadWriteStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined; // storage blocked, e.g. some private windows
  }
}

function isRecentGroup(value: unknown): value is RecentGroup {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.token === 'string' && v.token !== '' && typeof v.name === 'string' && typeof v.openedAt === 'string';
}

/** Remembered groups, most recently opened first. Anything malformed is dropped. */
export function readRecentGroups(storage: ReadStorage | undefined = defaultStorage()): RecentGroup[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(RECENT_GROUPS_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isRecentGroup)
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
      .slice(0, MAX_RECENT_GROUPS);
  } catch {
    return [];
  }
}

function write(groups: RecentGroup[], storage: ReadWriteStorage | undefined): void {
  try {
    storage?.setItem(RECENT_GROUPS_KEY, JSON.stringify(groups));
  } catch {
    // Not being able to remember is not worth an error message.
  }
}

/** Puts the group at the top of the list (updating its name if it was renamed). */
export function rememberGroup(
  group: { token: string; name: string },
  storage: ReadWriteStorage | undefined = defaultStorage(),
  now: Date = new Date(),
): void {
  if (!group.token) return;
  const others = readRecentGroups(storage).filter((g) => g.token !== group.token);
  write([{ token: group.token, name: group.name, openedAt: now.toISOString() }, ...others].slice(0, MAX_RECENT_GROUPS), storage);
}

/** Removes a group from this device's list. The group itself is untouched. */
export function forgetGroup(token: string, storage: ReadWriteStorage | undefined = defaultStorage()): void {
  write(
    readRecentGroups(storage).filter((g) => g.token !== token),
    storage,
  );
}

/**
 * Pulls the group token out of whatever someone pasted: a full group link,
 * a link to a screen inside the group, or the bare token. Returns null when
 * it does not look like either.
 */
export function parseGroupLink(text: string): string | null {
  const trimmed = text.trim();
  const fromLink = /\/g\/([A-Za-z0-9_-]{16,})(?:[/?#]|$)/.exec(trimmed);
  if (fromLink) return fromLink[1];
  return /^[A-Za-z0-9_-]{16,}$/.test(trimmed) ? trimmed : null;
}
