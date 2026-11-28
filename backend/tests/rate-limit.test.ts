import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Driver } from 'neo4j-driver';
import { buildApp } from '../src/app.js';

const driver = { close: async () => {} } as Driver;
const origin = 'http://localhost:3000';
const check = '/api/crafting/check';

test('the HTTP server bounds request reception and still accepts complete requests', async t => {
  const app = buildApp(driver, []);
  t.after(() => app.close());
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  assert.equal(app.server.requestTimeout, 10_000);
  assert.equal(app.server.headersTimeout, 10_000);

  const response = await fetch(url + check, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'FST_ERR_VALIDATION');
});

test('limits crafting before body validation and ignores forwarding headers by default', async t => {
  const app = buildApp(driver, [origin]);
  t.after(() => app.close());
  const request = () => app.inject({ method: 'POST', url: check, payload: {} });
  const first = await request();
  assert.equal(first.statusCode, 400);
  assert.equal(first.headers['x-ratelimit-limit'], '180');

  for (let call = 1; call < 180; call++) {
    assert.equal((await request()).statusCode, 400);
  }
  const blocked = await app.inject({
    method: 'POST', url: check, payload: {},
    headers: { origin, 'x-forwarded-for': '198.51.100.20' },
  });
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['retry-after']) > 0);
  assert.equal(blocked.headers['access-control-allow-origin'], origin);
});

test('behind Caddy, the nearest forwarded client has its own quota', async t => {
  const app = buildApp(driver, [], false, true);
  t.after(() => app.close());
  const submit = (forwardedFor: string) => app.inject({
    method: 'POST', url: check, payload: {},
    headers: { 'x-forwarded-for': forwardedFor },
  });
  assert.equal((await submit('198.51.100.20')).headers['x-ratelimit-remaining'], '179');
  assert.equal((await submit('192.0.2.10, 198.51.100.20')).headers['x-ratelimit-remaining'], '178');
  assert.equal((await submit('198.51.100.21')).headers['x-ratelimit-remaining'], '179');
});

test('shared challenge lookups use a separate quota from Daily and health', async t => {
  const queryable = { executeQuery: async () => ({ records: [] }), close: async () => {} } as unknown as Driver;
  const app = buildApp(queryable, [origin]);
  t.after(() => app.close());
  for (let call = 0; call < 31; call++) {
    assert.equal((await app.inject('/api/challenges/bad!')).statusCode, 404);
  }
  const health = await app.inject('/api/health');
  assert.equal(health.statusCode, 200);
  assert.equal(health.headers['x-ratelimit-remaining'], '29');
});
