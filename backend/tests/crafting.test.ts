import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compileRecipe, craftableResultIds, matchesGrid, type GraphRecipe, type Grid } from '../src/crafting/recipes.js';

const item = (id: string) => `minecraft:${id}`;
const grid = (...slots: (string | null)[]): Grid => slots.map(slot => slot === null ? null : item(slot));
const input = (id: string, quantity: number, members = [id]) =>
  ({ id: item(id), quantity, members: members.map(item) });

function fixture(id: string, requirements: GraphRecipe['requirements'], tags = new Map<string, string[]>()) {
  const sourceJson = readFileSync(new URL(
    `../../data/raw/minecraft-1.21.4/mcmeta/mcmeta-1.21.4-data-json/data/minecraft/recipe/${id}.json`, import.meta.url,
  ), 'utf8');
  const source = JSON.parse(sourceJson);
  return compileRecipe({
    id: item(id), type: source.type, sourceJson, requirements,
    result: { id: source.result.id, count: source.result.count ?? 1, name: id, iconPath: '/icons/test.png' },
  }, tags);
}

test('matches a horizontally mirrored, shifted shears recipe and rejects extra ingredients', () => {
  const recipe = fixture('shears', [input('iron_ingot', 2)]);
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
  const planks = fixture('stick', [input('planks', 2, ['oak_planks'])]);
  const bamboo = fixture('stick_from_bamboo_item', [input('bamboo', 2)]);
  assert.deepEqual(craftableResultIds([planks, bamboo], new Set(['oak_planks', 'bamboo'].map(item))),
    new Set([item('stick')]));
});


test('uses either coal or charcoal in the shapeless fire charge recipe', () => {
  const fuels = ['minecraft:charcoal', 'minecraft:coal'];
  const hash = createHash('sha256').update(JSON.stringify(fuels)).digest('hex');
  const recipe = fixture('fire_charge', [
    input('gunpowder', 1), input('blaze_powder', 1),
    { id: `generated:alternatives_${hash}`, quantity: 1, members: fuels },
  ]);
  assert.ok(matchesGrid(recipe, grid('coal', null, 'gunpowder', null, null, null, null, null, 'blaze_powder')));
  assert.ok(matchesGrid(recipe, grid('blaze_powder', null, null, null, 'charcoal', null, 'gunpowder', null, null)));
  assert.equal(matchesGrid(recipe, grid('charcoal', null, null, 'coal', 'gunpowder', null, null, null, null)), false);
});
