export type Item = { id: string; name: string; iconPath: string };
export type Result = Item & { count: number };
export type Hint = Pick<Item, 'id' | 'iconPath'>;
export type Challenge = {
  id: string; type: 'daily' | 'custom'; title: string; date: string | null;
  items: Item[]; totalResults: number; hints: Hint[];
};
export type Draft = { items: Item[]; totalResults: number };
export type SharedChallenge = { id: string; type: 'custom'; shareCode: string; shareUrl: string };
export type Grid = (string | null)[];
type Check = { valid: true; recipeId: string; result: Result } |
  { valid: false; recipeId: null; result: null };

const base = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://130.61.226.64').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(readonly status: number, readonly code?: string) { super(`API response: ${status}`); }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(base + path, { ...options, cache: 'no-store' });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiError(response.status, typeof error?.code === 'string' ? error.code : undefined);
  }
  return response.json();
}

export function getDaily(signal: AbortSignal) {
  return request<Challenge>('/api/challenges/daily', { signal });
}

export function checkGrid(challengeId: string, grid: Grid, signal: AbortSignal) {
  return post<Check>('/api/crafting/check', { challengeId, grid }, signal);
}

function post<T>(path: string, body: object, signal?: AbortSignal) {
  return request<T>(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal,
  });
}

export async function getChallenge(code: string, signal?: AbortSignal) {
  if (!/^[A-Za-z0-9_-]{16}$/.test(code)) throw new ApiError(404);
  return request<Challenge>(`/api/challenges/${encodeURIComponent(code)}`, { signal });
}

export function searchItems(query: string, signal: AbortSignal) {
  return request<{ items: Item[] }>(`/api/items/search?${new URLSearchParams({ q: query })}`, { signal });
}

export function generateChallenge(exclude?: string[], signal?: AbortSignal) {
  return post<Draft>('/api/challenges/generate', { exclude }, signal);
}

export function previewChallenge(items: string[], signal: AbortSignal) {
  return post<{ totalResults: number }>('/api/challenges/preview', { items }, signal);
}

export function createChallenge(items: string[]) {
  return post<SharedChallenge>('/api/challenges', { items });
}

export function challengePath(code: string) {
  return `/challenge/${encodeURIComponent(code)}`;
}
