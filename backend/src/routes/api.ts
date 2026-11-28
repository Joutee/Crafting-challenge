import type { FastifyInstance } from 'fastify';
import type { Grid } from '../crafting/recipes.js';
import type { GraphRepository } from '../repositories/graph.js';
import { checkCrafting, dailyChallenge, dailyChallengeId } from '../services/challenge.js';

const checkSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['challengeId', 'grid'],
    properties: {
      challengeId: { type: 'string', minLength: 1, maxLength: 100 },
      grid: {
        type: 'array', minItems: 9, maxItems: 9,
        items: { anyOf: [
          { type: 'string', pattern: '^[a-z0-9_.-]+:[a-z0-9_./-]+$', maxLength: 128 },
          { type: 'null' },
        ] },
      },
    },
  },
};

export function registerApi(app: FastifyInstance, graph: GraphRepository) {
  app.get('/api/health', async (request, reply) => {
    try {
      await graph.ping();
      return { status: 'ok', neo4j: 'ok' };
    } catch (error) {
      request.log.error(error);
      return reply.code(503).send({ status: 'unavailable', neo4j: 'unavailable' });
    }
  });

  app.get('/api/challenges/daily', async (_, reply) => {
    const challenge = await dailyChallenge(graph);
    return challenge ?? reply.code(404).send({ message: 'Daily challenge not found' });
  });

  app.post<{ Body: { challengeId: string; grid: Grid } }>('/api/crafting/check',
    { schema: checkSchema }, async ({ body }, reply) => {
      if (body.challengeId !== dailyChallengeId) {
        return reply.code(404).send({ message: 'Challenge not found' });
      }
      const challenge = await graph.daily(body.challengeId);
      if (!challenge) return reply.code(404).send({ message: 'Challenge not found' });
      return checkCrafting(graph, challenge, body.grid);
    });
}
