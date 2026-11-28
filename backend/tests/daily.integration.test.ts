import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.js';
import { craftableResultIds, type Grid } from '../src/crafting/recipes.js';
import { connect, database } from '../src/db.js';
import { GraphRepository, type Challenge } from '../src/repositories/graph.js';

const uri = process.env.DAILY_TEST_NEO4J_URI;
assert.ok(uri, 'Set DAILY_TEST_NEO4J_URI to an isolated graph with imported recipes');
process.env.NEO4J_URI = uri;

const dailyPath = '/api/challenges/daily';
const options = { frontendUrl: 'http://localhost:3000', minimumResults: 5 };

test('two instances atomically agree on the first Daily, persist it and roll over in UTC', async t => {
  const firstDate = '2026-12-01';
  const nextDate = '2026-12-02';
  const firstId = `daily-${firstDate}`;
  const nextId = `daily-${nextDate}`;
  let now = new Date(`${firstDate}T23:59:59.999Z`);
  const driver = connect();
  const graph = new GraphRepository(driver);
  t.after(() => driver.close());
  await graph.ensureChallengeConstraint();
  for (const id of [firstId, nextId]) assert.equal(await graph.challenge(id), null, 'Use a fresh test graph');

  const first = buildApp(connect(), [], false, false, { ...options, now: () => now });
  const second = buildApp(connect(), [], false, false, { ...options, now: () => now });
  t.after(async () => { await first.close(); await second.close(); });
  await first.inject({ method: 'HEAD', url: dailyPath });
  assert.equal(await graph.challenge(firstId), null);

  // Let both independent instances observe the missing node before either can write.
  const read = GraphRepository.prototype.challenge;
  const bothRead = Promise.withResolvers<void>();
  let misses = 0;
  const reads = t.mock.method(GraphRepository.prototype, 'challenge', async function (this: GraphRepository, id: string) {
    const result = await read.call(this, id);
    if (id === firstId && !result) {
      if (++misses === 2) bothRead.resolve();
      await bothRead.promise;
    }
    return result;
  });
  const responses = await Promise.all([first.inject(dailyPath), second.inject(dailyPath)]);
  reads.mock.restore();
  assert.equal(misses, 2);
  for (const response of responses) {
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  const daily = responses[0].json<Challenge & { totalResults: number; maxDiscoverable: number }>();
  assert.deepEqual(responses[1].json(), daily);
  assert.equal(daily.id, firstId);
  assert.equal(daily.type, 'daily');
  assert.equal(daily.date, firstDate);

  const ids = daily.items.map(item => item.id);
  assert.equal(ids.length, 7);
  assert.equal(new Set(ids).size, 7);
  const offers = ids.map((id, slot) => ({ id, slot }));
  assert.deepEqual(daily.items.map(({ id, slot }) => ({ id, slot })), offers);
  const { records } = await driver.executeQuery(`
    MATCH (c:Challenge {type: 'daily', date: date($date)})
    MATCH (c)-[offer:OFFERS]->(item:Item)
    RETURN c.id AS challengeId, item.id AS id, offer.slot AS slot ORDER BY slot
  `, { date: firstDate }, database);
  assert.deepEqual(records.map(record => record.toObject()), offers.map(offer => ({ challengeId: firstId, ...offer })));
  await assert.rejects(driver.executeQuery('CREATE (:Challenge {id: $id})', { id: firstId }),
    { code: 'Neo.ClientError.Schema.ConstraintValidationFailed' });

  const { recipes } = await graph.recipeCatalog();
  const offered = new Set(ids);
  const results = craftableResultIds(recipes, offered);
  assert.ok(results.size >= options.minimumResults);
  assert.equal(daily.totalResults, results.size);
  assert.equal(daily.maxDiscoverable, results.size);
  const preview = await first.inject({ method: 'POST', url: '/api/challenges/preview', payload: { items: ids } });
  assert.equal(preview.json().totalResults, results.size);

  const recipe = recipes.find(recipe => results.has(recipe.result.id) &&
    ('ingredients' in recipe ? recipe.ingredients : recipe.pattern.flat()).every(group =>
      !group || [...group].some(id => offered.has(id))))!;
  const select = (group: ReadonlySet<string> | null) => group ? [...group].find(id => offered.has(id))! : null;
  const grid: Grid = Array(9).fill(null);
  if ('ingredients' in recipe) recipe.ingredients.forEach((group, slot) => { grid[slot] = select(group); });
  else recipe.pattern.forEach((row, y) => row.forEach((group, x) => { grid[y * 3 + x] = select(group); }));
  const checked = await first.inject({ method: 'POST', url: '/api/crafting/check', payload: { challengeId: firstId, grid } });
  assert.ok(checked.json().valid);
  assert.ok(results.has(checked.json().result.id));

  assert.deepEqual((await first.inject(dailyPath)).json(), daily);
  await first.close();
  const restarted = buildApp(connect(), [], false, false, { ...options, now: () => now });
  t.after(() => restarted.close());
  assert.deepEqual((await restarted.inject(dailyPath)).json(), daily);

  now = new Date(`${nextDate}T00:00:00.000Z`);
  assert.equal(await graph.challenge(nextId), null);
  const tomorrow = await restarted.inject(dailyPath);
  assert.equal(tomorrow.statusCode, 200);
  assert.equal(tomorrow.json().id, nextId);
  assert.equal(tomorrow.headers['cache-control'], 'no-store');
  assert.deepEqual((await graph.challenge(firstId))?.items, daily.items);
  const { records: [counts] } = await driver.executeQuery(`
    MATCH (c:Challenge) WHERE c.id IN $ids
    MATCH (c)-[o:OFFERS]->()
    RETURN count(DISTINCT c) AS challenges, count(o) AS offers
  `, { ids: [firstId, nextId] }, database);
  assert.deepEqual(counts.toObject(), { challenges: 2, offers: 14 });
});

test('failed generation leaves no node and the next request retries', async t => {
  const date = '2026-12-03';
  const id = `daily-${date}`;
  const driver = connect();
  const app = buildApp(connect(), [], false, false, { ...options, now: () => new Date(`${date}T12:00:00Z`) });
  t.after(async () => { await app.close(); await driver.close(); });
  await new GraphRepository(driver).ensureChallengeConstraint();
  const count = async () => {
    const { records: [record] } = await driver.executeQuery(
      'MATCH (c:Challenge {id: $id}) RETURN count(c) AS count', { id }, database);
    return record.get('count');
  };
  assert.equal(await count(), 0, 'Use a fresh test graph');

  t.mock.method(GraphRepository.prototype, 'recipeCatalog', async () => ({ recipes: [], items: [] }), { times: 1 });
  const failed = await app.inject(dailyPath);
  assert.equal(failed.statusCode, 503);
  assert.equal(failed.headers['cache-control'], 'no-store');
  assert.equal(await count(), 0);
  const retried = await app.inject(dailyPath);
  assert.equal(retried.statusCode, 200);
  assert.equal(retried.json().id, id);
  assert.equal(await count(), 1);
});
