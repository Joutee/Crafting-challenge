export type Item = { id: string; name: string; iconPath: string };
export type Result = Item & { count: number };
export type Hint = Pick<Item, 'id' | 'iconPath'>;
export type DailyChallenge = { id: string; title: string; date: string; items: Item[]; totalResults: number; hints: Hint[] };
export type Grid = (string | null)[];
type Check = { valid: true; recipeId: string; result: Result } |
  { valid: false; recipeId: null; result: null };

const base = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://130.61.226.64').replace(/\/$/, '');

async function request<T>(path: string, options: RequestInit): Promise<T> {
  const response = await fetch(base + path, { ...options, cache: 'no-store' });
  if (!response.ok) throw new Error(`API response: ${response.status}`);
  return response.json();
}

export function getDaily(signal: AbortSignal) {
  return request<DailyChallenge>('/api/challenges/daily', { signal });
}

export function checkGrid(challengeId: string, grid: Grid, signal: AbortSignal) {
  return request<Check>('/api/crafting/check', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId, grid }), signal,
  });
}
