import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compileRecipe, craftableResultIds, matchesGrid, type GraphRecipe, type Grid } from '../src/crafting/recipes.js';

const item = (id: string) => `minecraft:${id}`;
const grid = (...slots: (string | null)[]): Grid => slots.map(slot => slot === null ? null : item(slot));
const input = (id: string, quantity: number, positions: number[] | null = null, members = [id]) =>
  ({ id: item(id), quantity, positions, members: members.map(item) });

function fixture(id: string, requirements: GraphRecipe['requirements']) {
  const sourceText = readFileSync(new URL(
    `../../data/raw/minecraft-1.21.4/mcmeta/mcmeta-1.21.4-data-json/data/minecraft/recipe/${id}.json`, import.meta.url,
  ), 'utf8');
  const source = JSON.parse(sourceText);
  return compileRecipe({
    id: item(id), shaped: source.type === 'minecraft:crafting_shaped', requirements,
    result: { id: source.result.id, count: source.result.count ?? 1, name: id, iconPath: '/icons/test.png' },
  });
}

test('matches a horizontally mirrored, shifted shears recipe and rejects extra ingredients', () => {
  const recipe = fixture('shears', [input('iron_ingot', 2, [1, 3])]);
  const shifted = grid(null, null, null, null, 'iron_ingot', null, null, null, 'iron_ingot');
  assert.ok(matchesGrid(recipe, shifted));
  const withExtraItem = [...shifted];
  withExtraItem[0] = item('stick');
  assert.equal(matchesGrid(recipe, withExtraItem), false);
  assert.equal(matchesGrid(recipe, grid('iron_ingot', 'iron_ingot', null, null, null, null, null, null, null)), false);
});

test('accepts a single iron block in any slot and rejects a second block', () => {
  const recipe = fixture('iron_ingot_from_iron_block', [input('iron_block', 1)]);
  assert.ok(matchesGrid(recipe, grid(null, null, null, null, null, null, null, null, 'iron_block')));
  assert.equal(matchesGrid(recipe, grid('iron_block', null, null, null, null, null, null, null, 'iron_block')), false);
});

test('counts planks and bamboo recipes for sticks as one discovered item', () => {
  const planks = fixture('stick', [input('planks', 2, [0, 3], ['oak_planks'])]);
  const bamboo = fixture('stick_from_bamboo_item', [input('bamboo', 2, [0, 3])]);
  assert.deepEqual(craftableResultIds([planks, bamboo], new Set(['oak_planks', 'bamboo'].map(item))),
    new Set([item('stick')]));
});

test('uses either coal or charcoal in the shapeless fire charge recipe', () => {
  const recipe = fixture('fire_charge', [
    input('gunpowder', 1), input('blaze_powder', 1),
    { id: 'generated:alternatives_test', quantity: 1, members: ['minecraft:charcoal', 'minecraft:coal'] },
  ]);
  assert.ok(matchesGrid(recipe, grid('coal', null, 'gunpowder', null, null, null, null, null, 'blaze_powder')));
  assert.ok(matchesGrid(recipe, grid('blaze_powder', null, null, null, 'charcoal', null, 'gunpowder', null, null)));
  assert.equal(matchesGrid(recipe, grid('charcoal', null, null, 'coal', 'gunpowder', null, null, null, null)), false);
});

test('matches a two-by-two square of mixed planks in all four corners', () => {
  const recipe = fixture('crafting_table', [input('planks', 4, [0, 1, 3, 4], ['oak_planks', 'birch_planks'])]);
  for (const offset of [0, 1, 3, 4]) {
    const slots: Grid = Array(9).fill(null);
    for (const pos of [0, 1, 3, 4]) slots[pos + offset] = item(pos % 2 ? 'oak_planks' : 'birch_planks');
    assert.ok(matchesGrid(recipe, slots));
  }
});

test('keeps the center of the chest empty even with the right total quantity', () => {
  const planks = [0, 1, 2, 3, 5, 6, 7, 8];
  const recipe = fixture('chest', [input('planks', 8, planks, ['spruce_planks'])]);
  const slots: Grid = Array.from({ length: 9 }, (_, i) => planks.includes(i) ? item('spruce_planks') : null);
  assert.ok(matchesGrid(recipe, slots));
  slots[4] = slots[0];
  slots[0] = null;
  assert.equal(matchesGrid(recipe, slots), false);
});

test('assigns each shapeless slot once when a repeated ingredient overlaps with a group', () => {
  const recipe = fixture('fire_charge', [input('coal', 2), input('fuels', 1, null, ['coal', 'charcoal'])]);
  assert.ok(matchesGrid(recipe, grid('coal', null, null, null, 'charcoal', null, null, null, 'coal')));
  assert.equal(matchesGrid(recipe, grid('coal', null, null, null, 'charcoal', null, null, null, 'charcoal')), false);
});

test('rejects invalid graph layouts while loading the catalog', () => {
  const failures: GraphRecipe['requirements'][] = [
    [],
    [input('stick', 1)],
    [input('stick', 2, [0])],
    [input('stick', 2, [0, 0])],
    [input('stick', 1, [0]), input('bamboo', 1, [0])],
    [input('stick', 2, [0, 9])],
    [input('stick', 2, [0, 1.5])],
    [input('stick', 1, [1])],
    [input('stick', 1, [3])],
  ];
  for (const requirements of failures) assert.throws(() => fixture('shears', requirements), /minecraft:shears/);
  for (const requirement of [input('coal', 0), input('coal', 10), input('coal', 1, [0]), input('fuels', 1, null, [])]) {
    assert.throws(() => fixture('fire_charge', [requirement]), /minecraft:fire_charge/);
  }
});

test('requires a native boolean shaped property in the graph', () => {
  const invalidFlags: unknown[] = [undefined, null, 'false', 'true', 0, 1];
  for (const shaped of invalidFlags) {
    const graph = {
      id: item('stick'), shaped, requirements: [input('bamboo', 2)],
      result: { id: item('stick'), count: 1, name: 'Stick', iconPath: '/icons/minecraft_stick.png' },
    };
    assert.throws(() => compileRecipe(graph as GraphRecipe), /shaped.*minecraft:stick/);
  }
});
