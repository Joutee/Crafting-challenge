import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import type { Driver } from 'neo4j-driver';
import { GraphRepository } from './repositories/graph.js';
import { registerApi, type ChallengeOptions } from './routes/api.js';

const requestTimeout = 10_000;

export function buildApp(driver: Driver, origins: string[], logger = false, behindCaddy = false,
  options: ChallengeOptions = { frontendUrl: 'http://localhost:3000', minimumResults: 5 },
) {
  const app = Fastify({
    logger,
    trustProxy: behindCaddy ? (_address, hop) => hop === 0 : false,
    bodyLimit: 4096,
    requestTimeout,
    http: { headersTimeout: requestTimeout, connectionsCheckingInterval: 1000 },
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
  });
  app.setErrorHandler<Error & { statusCode?: number }>((error, request, reply) => {
    if (error.statusCode && error.statusCode < 500) return reply.send(error);
    request.log.error(error);
    return reply.code(500).send({ message: 'Internal server error' });
  });
  const graph = new GraphRepository(driver);
  app.register(cors, { origin: origins });
  app.register(async api => {
    await api.register(rateLimit, { max: 30, timeWindow: '1 minute' });
    registerApi(api, graph, options);
  });
  app.addHook('onClose', () => driver.close());
  return app;
}
