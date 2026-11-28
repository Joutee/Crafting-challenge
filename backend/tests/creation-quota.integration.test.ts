import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { buildApp } from '../src/app.js';
import { connect } from '../src/db.js';
import { GraphRepository } from '../src/repositories/graph.js';

const uri = process.env.QUOTA_TEST_NEO4J_URI;
assert.ok(uri, 'Set QUOTA_TEST_NEO4J_URI to an isolated Neo4j database containing the seven test music discs');
process.env.NEO4J_URI = uri;

const discs = ['13', 'cat', 'blocks', 'chirp', 'far', 'mall', 'mellohi'].map(id => `minecraft:music_disc_${id}`);
const path = '/api/challenges';

test('the creation burst limit also applies to invalid requests', async t => {
  const app = buildApp(connect(), []);
  t.after(() => app.close());
  const submit = () => app.inject({
    method: 'POST', url: path, remoteAddress: '192.0.2.31', payload: { items: [] },
  });
  for (let n = 0; n < 10; n++) {
    assert.equal((await submit()).statusCode, 400);
  }
  const blocked = await submit();
  assert.equal(blocked.statusCode, 429, blocked.body);
  assert.notEqual(blocked.json().code, 'DAILY_CHALLENGE_LIMIT');
  const retryAfter = Number(blocked.headers['retry-after']);
  assert.ok(retryAfter > 0 && retryAfter <= 60);
});

test('ten successful custom challenges per IP persist across instances until midnight UTC', async t => {
  // A unique address in the IPv6 documentation range keeps repeated test runs independent.
  const prefix = `2001:db8:${randomBytes(2).toString('hex')}:${randomBytes(2).toString('hex')}::`;
  const client = prefix + '1';
  const otherClient = prefix + '2';
  let now = new Date('2026-12-11T23:58:29.500Z');
  const driver = connect();
  const ids: string[] = [];
  const applications = new Set<ReturnType<typeof buildApp>>();
  const startApp = () => {
    const app = buildApp(connect(), [], false, false, {
      minimumResults: 5, frontendUrl: 'http://localhost:3000', now: () => now,
    });
    applications.add(app);
    return app;
  };
  t.after(async () => {
    try {
      await Promise.all([...applications].map(app => app.close()));
      await driver.executeQuery('MATCH (c:Challenge {type: "custom"}) WHERE c.id IN $ids DETACH DELETE c', { ids });
    } finally {
      await driver.close();
    }
  });
  await new GraphRepository(driver).ensureChallengeConstraint();

  const create = async (app: ReturnType<typeof startApp>, ip = client, items = discs) => {
    const response = await app.inject({ method: 'POST', url: path, remoteAddress: ip, payload: { items } });
    if (response.statusCode === 201) ids.push(response.json().id);
    return response;
  };
  const countGraph = async () => {
    const { records: [record] } = await driver.executeQuery(`
      MATCH (c:Challenge {type: 'custom'})
      OPTIONAL MATCH (c)-[offer:OFFERS]->()
      RETURN count(DISTINCT c) AS challenges, count(offer) AS offers
    `);
    return { challenges: Number(record.get('challenges')), offers: Number(record.get('offers')) };
  };
  const before = await countGraph();
  const first = startApp();
  const second = startApp();
  const invalid = await create(second, client, [...discs.slice(0, 6), 'minecraft:unknown_test_disc']);
  assert.equal(invalid.statusCode, 400, invalid.body);
  for (let n = 0; n < 9; n++) {
    const response = await create(first);
    assert.equal(response.statusCode, 201, response.body);
  }

  const contenders = await Promise.all([create(first), create(second)]);
  assert.deepEqual(contenders.map(response => response.statusCode).sort(), [201, 429]);
  const blocked = contenders.find(response => response.statusCode === 429)!;
  assert.equal(blocked.json().code, 'DAILY_CHALLENGE_LIMIT');
  assert.equal(Number(blocked.headers['retry-after']), 91);
  assert.deepEqual(await countGraph(), { challenges: before.challenges + 10, offers: before.offers + 70 });

  for (const app of [first, second]) {
    await app.close();
    applications.delete(app);
  }
  const restarted = startApp();
  const expandedClient = client.replace('::', ':0:0:0:').replace('2001:db8:', '2001:0db8:');
  const stillBlocked = await create(restarted, expandedClient);
  assert.equal(stillBlocked.statusCode, 429, stillBlocked.body);
  assert.equal(stillBlocked.json().code, 'DAILY_CHALLENGE_LIMIT');
  assert.equal(Number(stillBlocked.headers['retry-after']), 91);
  const read = await restarted.inject({ url: `${path}/${ids[0]}`, remoteAddress: client });
  assert.equal(read.statusCode, 200, read.body);
  assert.deepEqual(read.json().items.map((item: { id: string }) => item.id), discs.toSorted());
  const checked = await restarted.inject({ method: 'POST', url: '/api/crafting/check', remoteAddress: client,
    payload: { challengeId: ids[0], grid: Array(9).fill(null) } });
  assert.equal(checked.statusCode, 200, checked.body);
  assert.equal(checked.json().valid, false);

  const independent = await create(restarted, otherClient);
  assert.equal(independent.statusCode, 201, independent.body);
  now = new Date('2026-12-12T00:00:00.000Z');
  const tomorrow = await create(restarted);
  assert.equal(tomorrow.statusCode, 201, tomorrow.body);
  assert.deepEqual(await countGraph(), { challenges: before.challenges + 12, offers: before.offers + 84 });
});
