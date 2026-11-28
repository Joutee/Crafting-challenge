import assert from 'node:assert/strict';
import { test } from 'node:test';

const api = process.env.MVP_API_URL ?? 'http://127.0.0.1:18353';
const id = (name: string) => `minecraft:${name}`;
const items = ['iron_ingot', 'stick', 'charcoal', 'oak_planks', 'string', 'cobblestone', 'redstone'].map(id);
const get = (path: string) => fetch(`${api}/api/${path}`);
const post = (path: string, body: unknown) => fetch(`${api}/api/${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('search finds items by name and namespaced ID', async () => {
  for (const query of ['iron ingot', 'minecraft:iron_ingot']) {
    const response = await get(`items/search?q=${encodeURIComponent(query)}`);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).items[0], {
      id: id('iron_ingot'), name: 'Iron Ingot', iconPath: '/icons/minecraft_iron_ingot.png',
    });
  }
});

test('generation and reroll return distinct playable drafts with graph-backed preview counts', async () => {
  let previous: string[] | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await post('challenges/generate', { exclude: previous });
    assert.equal(response.status, 200);
    const draft = await response.json();
    const ids = draft.items.map((item: { id: string; iconPath: string }) => {
      assert.match(item.iconPath, /^\/icons\/minecraft_.+\.png$/);
      return item.id;
    });
    assert.equal(new Set(ids).size, 7);
    assert.notDeepEqual([...ids].sort(), previous?.slice().sort());
    assert.ok(draft.totalResults >= 5);
    assert.equal(draft.id, undefined);
    const preview = await post('challenges/preview', { items: ids });
    assert.deepEqual(await preview.json(), { totalResults: draft.totalResults });
    previous = ids;
  }
});

test('preview and creation reject duplicates and missing items', async () => {
  for (const route of ['challenges/preview', 'challenges']) {
    assert.equal((await post(route, { items: [...items.slice(0, 6), items[0]] })).status, 400);
    assert.equal((await post(route, { items: [...items.slice(0, 6), id('does_not_exist')] })).status, 400);
  }
});

test('custom challenges list offers by item ID, use unique codes and enforce allowed items', async () => {
  const codes = new Set<string>();
  for (const offered of [items, items.slice().reverse()]) {
    const response = await post('challenges', { items: offered });
    assert.equal(response.status, 201);
    const created = await response.json();
    assert.equal(created.id, created.shareCode);
    assert.match(created.id, /^[A-Za-z0-9_-]{16}$/);
    assert.equal(new URL(created.shareUrl).pathname, `/challenge/${created.id}`);
    codes.add(created.id);
    const loaded = await get(`challenges/${created.id}`);
    assert.equal(loaded.status, 200);
    const saved = await loaded.json();
    assert.equal(saved.type, 'custom');
    assert.deepEqual(saved.items.map((item: { id: string }) => item.id), offered.toSorted());
    assert.ok(saved.totalResults > 0);
    const grid = [id('charcoal'), null, null, id('stick'), null, null, null, null, null];
    const craft = await post('crafting/check', { challengeId: created.id, grid });
    assert.equal((await craft.json()).result.id, id('torch'));
    grid[0] = id('coal');
    const unsupported = await post('crafting/check', { challengeId: created.id, grid });
    assert.equal((await unsupported.json()).valid, false);
  }
  assert.equal(codes.size, 2);
});

test('unknown or malformed codes return 404', async () => {
  for (const code of ['bad!', 'zzzzzzzzzzzzzzzz']) assert.equal((await get(`challenges/${code}`)).status, 404);
});
