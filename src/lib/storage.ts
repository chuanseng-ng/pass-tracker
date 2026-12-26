/** Returns browser localStorage when accessible, or undefined when unavailable or blocked. */
export function defaultStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined; // storage blocked, e.g. some private windows
  }
}
