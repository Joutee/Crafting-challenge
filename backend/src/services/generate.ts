import { performance } from 'node:perf_hooks';
import { craftableResultIds, recipeIngredients, type Item, type Recipe } from '../crafting/recipes.js';
import type { GraphRepository } from '../repositories/graph.js';

export async function generateChallengeItems(graph: GraphRepository, minimum: number, exclude?: string[]) {
  const { recipes, items } = await graph.recipeCatalog();
  return generateDraft(recipes, items, minimum, exclude);
}

function random<T>(values: readonly T[]): T {
  return values[Math.floor(Math.random() * values.length)];
}

export function generateDraft(
  recipes: Recipe[], items: Item[], minimum: number, exclude: string[] = [],
) {
  const deadline = performance.now() + 250;
  const byId = new Map(items.map(item => [item.id, item]));
  const requirements = recipes.map(recipe =>
    [...new Set(recipeIngredients(recipe))].map(group => [...group].filter(id => byId.has(id))),
  ).filter(groups => groups.every(group => group.length > 0));
  const pool = [...new Set(requirements.flat(2))];
  if (pool.length < 7) return null;

  const excluded = new Set(exclude);
  for (let attempt = 0; attempt < 48 && performance.now() < deadline; attempt++) {
    const ids = new Set<string>();

    // Seed from complete recipes. Reuse already offered alternatives where possible.
    for (let draw = 0; draw < 32 && ids.size < 7; draw++) {
      const candidate = new Set(ids);
      for (const group of random(requirements)) {
        if (!group.some(id => candidate.has(id))) candidate.add(random(group));
      }
      if (candidate.size <= 7) for (const id of candidate) ids.add(id);
    }

    const remaining = pool.filter(id => !ids.has(id));
    while (ids.size < 7) ids.add(remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0]);

    if (excluded.size === 7 && [...ids].every(id => excluded.has(id))) continue;
    const totalResults = craftableResultIds(recipes, ids).size;
    if (totalResults >= minimum) return { items: [...ids].map(id => byId.get(id)!), totalResults };
  }
  return null;
}
