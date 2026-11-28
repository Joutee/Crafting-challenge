export type Item = { id: string; name: string; iconPath: string };
export type CraftResult = Item & { count: number };
export type Grid = (string | null)[];
type Accepts = ReadonlySet<string>;
type Requirement = { id: string; quantity: number; positions?: number[] | null; members: string[] };

export type GraphRecipe = {
  id: string;
  shaped: boolean;
  requirements: Requirement[];
  result: CraftResult;
};

type Shaped = { pattern: (Accepts | null)[][] };
type Shapeless = { ingredients: Accepts[] };
export type Recipe = { id: string; size: number; result: CraftResult } & (Shaped | Shapeless);

// Vanilla matches the bounding rectangle of occupied slots.
function occupiedBounds<T>(rows: (T | null)[][]): (T | null)[][] {
  const occupiedRows = rows.map(row => row.some(value => value !== null));
  const firstRow = occupiedRows.indexOf(true);
  if (firstRow === -1) return [];
  const occupiedColumns = rows[0].map((_, col) => rows.some(row => row[col] !== null));
  return rows.slice(firstRow, occupiedRows.lastIndexOf(true) + 1).map(row =>
    row.slice(occupiedColumns.indexOf(true), occupiedColumns.lastIndexOf(true) + 1));
}

export function compileRecipe({ id, shaped, requirements, result }: GraphRecipe): Recipe {
  if (typeof shaped !== 'boolean') {
    throw new Error(`Expected a boolean shaped flag for ${id}`);
  }
  if (!result.id || !Number.isSafeInteger(result.count) || result.count < 1) {
    throw new Error(`Invalid recipe output for ${id}`);
  }

  const size = requirements.reduce((sum, need) => sum + need.quantity, 0);
  if (!Number.isInteger(size) || size < 1 || size > 9) {
    throw new Error(`Invalid total ingredient quantity for ${id}`);
  }
  const ingredients: Accepts[] = [];
  const slots: (Accepts | null)[] = Array(9).fill(null);
  for (const need of requirements) {
    if (!Number.isInteger(need.quantity) || need.quantity < 1 || need.quantity > 9 || !need.members.length) {
      throw new Error(`Invalid requirement ${need.id} for ${id}`);
    }
    const accepted = new Set(need.members);
    if (!shaped) {
      if (need.positions != null) throw new Error(`Unexpected positions on shapeless recipe ${id}`);
      for (let i = 0; i < need.quantity; i++) ingredients.push(accepted);
      continue;
    }
    if (!Array.isArray(need.positions) || need.positions.length !== need.quantity) {
      throw new Error(`Invalid position count for ${need.id} in ${id}`);
    }
    for (const position of need.positions) {
      if (!Number.isInteger(position) || position < 0 || position > 8 || slots[position] !== null) {
        throw new Error(`Invalid or overlapping position ${position} in ${id}`);
      }
      slots[position] = accepted;
    }
  }

  if (!shaped) return { id, result, size, ingredients };
  const rows = [slots.slice(0, 3), slots.slice(3, 6), slots.slice(6)];
  if (!rows[0].some(slot => slot !== null) || !rows.some(row => row[0] !== null)) {
    throw new Error(`Positions must start at the top and left bounds in ${id}`);
  }
  return { id, result, size, pattern: occupiedBounds(rows) };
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
