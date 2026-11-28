import type { Item } from './api';

const key = (challengeId: string) => `crafting-challenge:${challengeId}`;
const isItem = (value: unknown): value is Item => {
  if (!value || typeof value !== 'object') return false;
  const { id, name, iconPath } = value as Partial<Item>;
  return typeof id === 'string' && typeof name === 'string' &&
    typeof iconPath === 'string' && /^\/icons\/[a-z0-9_]+\.png$/.test(iconPath);
};

export function loadProgress(challengeId: string): Item[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(challengeId)) ?? '[]');
    return Array.isArray(saved) ? [...new Map(saved.filter(isItem).map(item => [item.id, item])).values()] : [];
  } catch {
    return [];
  }
}

export function saveProgress(challengeId: string, items: Item[]) {
  try {
    localStorage.setItem(key(challengeId), JSON.stringify(items));
  } catch {
    // Play remains available with in-memory progress when storage is blocked.
  }
}

export function loadOrStartChallenge(challengeId: string): number {
  const storageKey = `${key(challengeId)}:startedAt`;
  const now = Date.now();
  try {
    const saved = Number(localStorage.getItem(storageKey));
    if (Number.isSafeInteger(saved) && saved > 0) return saved;
    localStorage.setItem(storageKey, String(now));
  } catch {
    // The timer still runs for this visit when storage is unavailable.
  }
  return now;
}

export function loadFinishSeconds(challengeId: string): number | null {
  try {
    const saved = localStorage.getItem(`${key(challengeId)}:finishSeconds`);
    if (saved !== null && /^\d+$/.test(saved) && Number.isSafeInteger(Number(saved))) return Number(saved);
  } catch {
    // Storage is optional.
  }
  return null;
}

export function recordFinishSeconds(challengeId: string, startedAt: number): number {
  const previous = loadFinishSeconds(challengeId);
  if (previous !== null) return previous;
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  try {
    localStorage.setItem(`${key(challengeId)}:finishSeconds`, String(seconds));
  } catch {
    // Keep the result in memory for this visit.
  }
  return seconds;
}

export function formatDuration(seconds: number): string {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, '0')).join(':');
}
