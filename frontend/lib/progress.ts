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
