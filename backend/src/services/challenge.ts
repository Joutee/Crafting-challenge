import { createHash, randomBytes } from 'node:crypto';
import { isIPv6, SocketAddress } from 'node:net';
import { craftableResultIds, matchesGrid, type Grid } from '../crafting/recipes.js';
import { itemIconPath, type GraphRepository, type Challenge } from '../repositories/graph.js';

export async function reachableResults(graph: GraphRepository, challenge: Challenge) {
  const ids = challenge.items.map(item => item.id);
  return possibleResults(graph, ids);
}

export async function possibleResults(graph: GraphRepository, ids: string[]) {
  const { recipes } = await graph.recipeCatalog();
  return craftableResultIds(recipes, new Set(ids));
}

export async function challengeDetails(graph: GraphRepository, id: string, type: Challenge['type']) {
  const challenge = await graph.challenge(id);
  if (challenge?.type !== type) return null;
  return describeChallenge(graph, challenge);
}

export async function describeChallenge(graph: GraphRepository, challenge: Challenge) {
  const results = await reachableResults(graph, challenge);
  const hints = [...results].map(id => ({ id, iconPath: itemIconPath(id) }));
  return { ...challenge, totalResults: results.size, hints };
}

export const shareCode = /^[A-Za-z0-9_-]{16}$/;

export async function createCustomChallenge(graph: GraphRepository, ids: string[], ip: string, now: Date) {
  const day = now.toISOString().slice(0, 10);
  const address = isIPv6(ip) ? new SocketAddress({ family: 'ipv6', address: ip }).address.replace(/^::ffff:/, '') : ip;
  const digest = createHash('sha256').update(`${day}:${address}`).digest('hex');
  // Keep yesterday's counters while transactions spanning UTC midnight finish.
  const pruneBefore = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const quota = { key: `${day}:${digest}`, pruneBefore };
  for (let attempt = 0; attempt < 4; attempt++) {
    const id = randomBytes(12).toString('base64url');
    if (id.startsWith('daily-')) continue;
    const outcome = await graph.create(id, ids, null, quota);
    if (outcome === 'invalid') return null;
    if (outcome === 'created') return id;
  }
  throw new Error('Unable to allocate a challenge code');
}

const invalid = { valid: false, recipeId: null, result: null } as const;

export async function checkCrafting(graph: GraphRepository, challenge: Challenge, grid: Grid) {
  const items = grid.filter(item => item !== null);
  const ids = [...new Set(items)];
  const allowed = new Set(challenge.items.map(item => item.id));
  if (ids.length === 0 || ids.some(id => !allowed.has(id))) return invalid;

  const { recipes } = await graph.recipeCatalog();
  const candidates = recipes.filter(recipe => recipe.size === items.length);
  const recipe = candidates.find(candidate => matchesGrid(candidate, grid));
  return recipe ? { valid: true, recipeId: recipe.id, result: recipe.result } as const : invalid;
}
