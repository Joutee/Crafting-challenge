import { craftableResultIds, matchesGrid, type Grid } from '../crafting/recipes.js';
import { itemIconPath, type GraphRepository, type Challenge } from '../repositories/graph.js';

export const dailyChallengeId = 'daily-seed-001';

export async function reachableResults(graph: GraphRepository, challenge: Challenge) {
  const ids = challenge.items.map(item => item.id);
  return craftableResultIds(await graph.recipes(ids), new Set(ids));
}

export async function dailyChallenge(graph: GraphRepository) {
  const challenge = await graph.daily(dailyChallengeId);
  if (!challenge) return null;
  const results = await reachableResults(graph, challenge);
  const hints = [...results].map(id => ({ id, iconPath: itemIconPath(id) }));
  return { ...challenge, totalResults: results.size, hints };
}

const invalid = { valid: false, recipeId: null, result: null } as const;

export async function checkCrafting(graph: GraphRepository, challenge: Challenge, grid: Grid) {
  const items = grid.filter(item => item !== null);
  const ids = [...new Set(items)];
  const allowed = new Set(challenge.items.map(item => item.id));
  if (ids.length === 0 || ids.some(id => !allowed.has(id))) return invalid;

  const candidates = await graph.recipes(ids, items.length);
  const recipe = candidates.find(candidate => matchesGrid(candidate, grid));
  return recipe ? { valid: true, recipeId: recipe.id, result: recipe.result } as const : invalid;
}
