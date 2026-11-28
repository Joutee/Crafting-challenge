import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { connect, database } from '../src/db.js';
import { GraphRepository } from '../src/repositories/graph.js';

const driver = connect();
const graph = new GraphRepository(driver);
const api = process.env.MVP_API_URL ?? 'http://127.0.0.1:18353';
const post = (path: string, body: unknown) => fetch(`${api}/api/challenges${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const discs = ['13', 'cat', 'blocks', 'chirp', 'far', 'mall', 'mellohi'].map(id => `minecraft:music_disc_${id}`);
after(() => driver.close());

async function customCounts() {
  const { records: [record] } = await driver.executeQuery(`
    MATCH (challenge:Challenge {type: 'custom'})
    OPTIONAL MATCH (challenge)-[offer:OFFERS]->()
    RETURN count(DISTINCT challenge) AS challenges, count(offer) AS offers
  `, {}, database);
  return { challenges: record.get('challenges') as number, offers: record.get('offers') as number };
}

test('generate, preview and invalid creation leave Neo4j untouched', async () => {
  const before = await customCounts();
  const generated = await post('/generate', {});
  assert.equal(generated.status, 200);
  const preview = await post('/preview', { items: discs });
  assert.equal(preview.status, 200);
  assert.deepEqual(await preview.json(), { totalResults: 0 });
  const invalid = await post('', { items: [...discs.slice(0, 6), 'minecraft:missing_item'] });
  assert.equal(invalid.status, 400);
  assert.deepEqual(await customCounts(), before);
});

test('a zero-result challenge commits seven distinct offers and a collision keeps that node intact', async () => {
  const before = await customCounts();
  const response = await post('', { items: discs });
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.deepEqual(await customCounts(), { challenges: before.challenges + 1, offers: before.offers + 7 });
  assert.equal(await graph.create(id, discs.slice().reverse()), 'collision');
  assert.deepEqual(await customCounts(), { challenges: before.challenges + 1, offers: before.offers + 7 });

  const { records } = await driver.executeQuery(`
    MATCH (:Challenge {id: $id, type: 'custom'})-[offer:OFFERS]->(item:Item)
    RETURN item.id AS id, properties(offer) AS properties ORDER BY id
  `, { id }, database);
  assert.deepEqual(records.map(record => record.toObject()), discs.toSorted().map(id => ({ id, properties: {} })));
});
