import assert from 'node:assert/strict';
import { before, test } from 'node:test';

const api = process.env.MVP_API_URL ?? 'http://127.0.0.1:18353';
let challengeId: string;
const id = (name: string) => `minecraft:${name}`;
const invalid = { valid: false, recipeId: null, result: null };

before(async () => {
  const response = await fetch(`${api}/api/challenges`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: ['oak_planks', 'stick', 'iron_ingot', 'string', 'coal', 'cobblestone', 'redstone'].map(id) }),
  });
  assert.equal(response.status, 201);
  challengeId = (await response.json()).id;
});

async function check(grid: unknown[], challenge = challengeId) {
  return fetch(`${api}/api/crafting/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId: challenge, grid }),
  });
}

const layout = (...rows: string[]) => rows.join('').split('').map(symbol => ({
  i: id('iron_ingot'), s: id('stick'), t: id('string'), c: id('coal'), p: id('oak_planks'),
})[symbol] ?? null);

test('health API verifies Neo4j and supports the local frontend origin', async () => {
  const response = await fetch(`${api}/api/health`, { headers: { Origin: 'http://localhost:3000' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  assert.deepEqual(await response.json(), { status: 'ok', neo4j: 'ok' });
});

test('daily API returns seven offers sorted by item ID and unique results for the current UTC date', async () => {
  const date = new Date().toISOString().slice(0, 10);
  const response = await fetch(`${api}/api/challenges/daily`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const daily = await response.json();
  assert.equal(daily.id, `daily-${date}`);
  assert.equal(daily.title, 'Daily Crafting Challenge');
  assert.equal(daily.date, date);
  const ids = daily.items.map((item: { id: string }) => item.id);
  assert.equal(ids.length, 7);
  assert.equal(new Set(ids).size, 7);
  assert.deepEqual(ids, ids.toSorted());
  assert.equal(daily.maxDiscoverable, daily.totalResults);
  const hintIds = daily.hints.map((hint: { id: string }) => hint.id);
  assert.equal(hintIds.length, daily.totalResults);
  assert.equal(new Set(hintIds).size, daily.totalResults);
  for (const hint of daily.hints) assert.equal(hint.iconPath, `/icons/${hint.id.replace(':', '_')}.png`);
  for (const item of daily.items) {
    assert.equal(Object.hasOwn(item, 'slot'), false);
    assert.ok(item.name.length > 0);
    assert.equal(item.iconPath, `/icons/${item.id.replace(':', '_')}.png`);
  }
});

test('check returns iron pickaxe from its shaped tag recipe', async () => {
  const response = await check(layout('iii', ' s ', ' s '));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    valid: true, recipeId: id('iron_pickaxe'), result: {
      id: id('iron_pickaxe'), name: 'Iron Pickaxe', count: 1, iconPath: '/icons/minecraft_iron_pickaxe.png',
    },
  });
});

test('check accepts horizontal mirroring and shifting of shears', async () => {
  for (const grid of [layout(' i ', 'i  ', '   '), layout('   ', ' i ', '  i')]) {
    const result = await (await check(grid)).json();
    assert.equal(result.recipeId, id('shears'));
  }
});

test('check accepts the coal alternative of the shifted torch recipe', async () => {
  const result = await (await check(layout('   ', '  c', '  s'))).json();
  assert.equal(result.recipeId, id('torch'));
  assert.equal(result.result.count, 4);
});

test('check accepts shapeless iron nuggets in either corner', async () => {
  for (const grid of [layout('i  ', '   ', '   '), layout('   ', '   ', '  i')]) {
    const result = await (await check(grid)).json();
    assert.equal(result.recipeId, id('iron_nugget'));
    assert.equal(result.result.count, 9);
  }
});

test('check rejects invalid layouts, quantities and items outside the challenge', async () => {
  const charcoal = layout(' c ', ' s ', '   ');
  charcoal[1] = id('charcoal');
  const nonItem = layout(' c ', ' s ', '   ');
  nonItem[1] = id('unregistered_item');
  for (const grid of [layout('iii', 's  ', 's  '), layout('iii', ' s ', 'ss '),
    layout('   ', '   ', '   '), charcoal, nonItem]) {
    const response = await check(grid);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), invalid);
  }
});

test('check rejects malformed bodies and unknown challenge IDs', async () => {
  assert.equal((await check([])).status, 400);
  assert.equal((await check(Array(9).fill('iron ingot'))).status, 400);
  assert.equal((await check(Array(9).fill(12))).status, 400);
  assert.equal((await check(Array(9).fill(null), 'missing')).status, 404);
});
