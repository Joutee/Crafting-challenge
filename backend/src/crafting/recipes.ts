import { createHash } from 'node:crypto';

export type Item = { id: string; name: string; iconPath: string };
export type CraftResult = Item & { count: number };
export type Grid = (string | null)[];
type Ingredient = string | string[];
type Accepts = ReadonlySet<string>;
type Requirement = { id: string; quantity: number; members: string[] };

export type GraphRecipe = {
  id: string;
  type: string;
  sourceJson: string;
  requirements: Requirement[];
  result: CraftResult;
};

type Shaped = { pattern: (Accepts | null)[][] };
type Shapeless = { ingredients: Accepts[] };
export type Recipe = { id: string; size: number; result: CraftResult } & (Shaped | Shapeless);

function namespaced(id: string): string {
  return id.includes(':') ? id : `minecraft:${id}`;
}

function requirementId(ingredient: Ingredient, tags: ReadonlyMap<string, string[]>): string {
  if (typeof ingredient === 'string') return namespaced(ingredient.replace(/^#/, ''));
  // Match the canonical group ID used in the graph import.
  const members = new Set(ingredient.flatMap(id => {
    if (!id.startsWith('#')) return [namespaced(id)];
    const tag = tags.get(namespaced(id.slice(1)));
    if (!tag?.length) throw new Error(`Missing group for ${id}`);
    return tag;
  }));
  const hash = createHash('sha256').update(JSON.stringify([...members].sort())).digest('hex');
  return `generated:alternatives_${hash}`;
}

// Vanilla matches the bounding rectangle of occupied slots.
function occupiedBounds<T>(rows: (T | null)[][]): (T | null)[][] {
  const occupiedRows = rows.map(row => row.some(value => value !== null));
  const firstRow = occupiedRows.indexOf(true);
  if (firstRow === -1) return [];
  const occupiedColumns = rows[0].map((_, col) => rows.some(row => row[col] !== null));
  return rows.slice(firstRow, occupiedRows.lastIndexOf(true) + 1).map(row =>
    row.slice(occupiedColumns.indexOf(true), occupiedColumns.lastIndexOf(true) + 1));
}

export function compileRecipe(graph: GraphRecipe, tags: ReadonlyMap<string, string[]>): Recipe {
  const { id, result } = graph;
  const source = JSON.parse(graph.sourceJson);
  if (source.type !== graph.type || namespaced(source.result.id) !== result.id ||
      (source.result.count ?? 1) !== result.count) {
    throw new Error(`Recipe output or type differs from graph: ${id}`);
  }

  const remaining = new Map(graph.requirements.map(row => [row.id, row.quantity]));
  const members = new Map(graph.requirements.map(row => [row.id, new Set(row.members)]));
  let size = 0;
  function resolve(ingredient: Ingredient): Accepts {
    const target = requirementId(ingredient, tags);
    const left = remaining.get(target) ?? 0;
    const accepted = members.get(target);
    if (!left || !accepted?.size) throw new Error(`Missing graph requirement ${target} for ${id}`);
    remaining.set(target, left - 1);
    size++;
    return accepted;
  }

  let layout: Shaped | Shapeless;
  if (graph.type === 'minecraft:crafting_shaped') {
    const rows = (source.pattern as string[]).map(row => [...row].map(char =>
      char === ' ' ? null : resolve(source.key[char])));
    layout = { pattern: occupiedBounds(rows) };
  } else if (graph.type === 'minecraft:crafting_shapeless') {
    layout = { ingredients: (source.ingredients as Ingredient[]).map(resolve) };
  } else {
    throw new Error(`Unsupported recipe type: ${graph.type}`);
  }

  if (size < 1 || size > 9 || [...remaining.values()].some(quantity => quantity !== 0)) {
    throw new Error(`Recipe quantities differ from graph: ${id}`);
  }
  return { id, result, size, ...layout };
}

export function recipeIngredients(recipe: Recipe): readonly Accepts[] {
  return 'ingredients' in recipe ? recipe.ingredients : recipe.pattern.flatMap(group => group.filter(slot => slot !== null));
}

function matchesShapeless(ingredients: Accepts[], items: string[]): boolean {
  // Each grid slot can fulfill exactly one requirement, even if groups overlap.
  const choices = ingredients.map(ingredient => items.flatMap((id, slot) =>
    ingredient.has(id) ? [slot] : [])).sort((a, b) => a.length - b.length);
  const used = new Set<number>();
  function assign(index: number): boolean {
    if (index === choices.length) return true;
    for (const slot of choices[index]) {
      if (used.has(slot)) continue;
      used.add(slot);
      if (assign(index + 1)) return true;
      used.delete(slot);
    }
    return false;
  }
  return assign(0);
}

export function matchesGrid(recipe: Recipe, grid: Grid): boolean {
  const items = grid.filter(id => id !== null);
  if (grid.length !== 9 || recipe.size !== items.length) return false;
  if ('ingredients' in recipe) return matchesShapeless(recipe.ingredients, items);

  const rows = occupiedBounds([grid.slice(0, 3), grid.slice(3, 6), grid.slice(6)]);
  const { pattern } = recipe;
  if (rows.length !== pattern.length || rows[0].length !== pattern[0].length) return false;
  return [false, true].some(mirrored => rows.every((row, y) => row.every((id, x) => {
    const expected = pattern[y][mirrored ? row.length - 1 - x : x];
    return id === null ? expected === null : (expected?.has(id) ?? false);
  })));
}

export function craftableResultIds(recipes: Recipe[], offeredIds: ReadonlySet<string>): Set<string> {
  const results = new Set<string>();
  for (const recipe of recipes) {
    if (recipeIngredients(recipe).every(group => {
      for (const id of group) if (offeredIds.has(id)) return true;
      return false;
    })) {
      results.add(recipe.result.id);
    }
  }
  return results;
}
