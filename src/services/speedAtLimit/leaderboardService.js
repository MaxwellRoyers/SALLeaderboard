const DEFAULT_DATABASE_URL = 'https://speed-at-limit-default-rtdb.firebaseio.com';
const CACHE_MS = 30_000;
const TIMEOUT_MS = 8_000;

let cache = { expiresAt: 0, entries: [] };

export class LeaderboardAccessError extends Error {}

/** Converts the raw Leaderboard node into a list sorted by score (highest first). */
export function parseLeaderboard(data) {
  return Object.entries(data || {})
    .map(([key, value]) => ({
      id: key,
      name: String(value?.name || key),
      score: Number(value?.score),
    }))
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => b.score - a.score);
}

export async function fetchLeaderboard() {
  if (Date.now() < cache.expiresAt) {
    return cache.entries;
  }

  const baseUrl = (process.env.FIREBASE_DATABASE_URL || DEFAULT_DATABASE_URL).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/Leaderboard.json`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (response.status === 401 || response.status === 403) {
    throw new LeaderboardAccessError('Firebase rules deny reading /Leaderboard');
  }
  if (!response.ok) {
    throw new Error(`Firebase responded with HTTP ${response.status}`);
  }

  const entries = parseLeaderboard(await response.json());
  cache = { expiresAt: Date.now() + CACHE_MS, entries };
  return entries;
}
