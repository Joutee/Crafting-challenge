import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { Driver } from 'neo4j-driver';
import { GraphRepository } from './repositories/graph.js';
import { registerApi } from './routes/api.js';

export function buildApp(driver: Driver, origins: string[], logger = false) {
  const app = Fastify({
    logger,
    bodyLimit: 4096,
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
  });
  app.setErrorHandler<Error & { statusCode?: number }>((error, request, reply) => {
    if (error.statusCode && error.statusCode < 500) return reply.send(error);
    request.log.error(error);
    return reply.code(500).send({ message: 'Internal server error' });
  });
  app.register(cors, { origin: origins });
  registerApi(app, new GraphRepository(driver));
  app.addHook('onClose', () => driver.close());
  return app;
}
