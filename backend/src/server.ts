import { buildApp } from './app.js';
import { connect } from './db.js';
import { GraphRepository } from './repositories/graph.js';

const origins = (process.env.FRONTEND_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000')
  .split(',').map(origin => origin.trim()).filter(Boolean);
const frontendUrl = new URL(process.env.PUBLIC_FRONTEND_URL ?? 'http://localhost:3000');
if (!['http:', 'https:'].includes(frontendUrl.protocol) || frontendUrl.username || frontendUrl.password) {
  throw new Error('PUBLIC_FRONTEND_URL must be an HTTP(S) URL');
}
const minimumResults = Number(process.env.CHALLENGE_MIN_RESULTS ?? 5);
if (!Number.isSafeInteger(minimumResults) || minimumResults < 1) {
  throw new Error('CHALLENGE_MIN_RESULTS must be a positive integer');
}
const driver = connect();
const app = buildApp(driver, origins, true, process.env.BEHIND_CADDY === 'true', {
  frontendUrl: frontendUrl.origin, minimumResults,
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close(); });
}

try {
  await new GraphRepository(driver).ensureChallengeConstraint();
  await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 3000) });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
