import type { FastifyInstance } from 'fastify';
import { isIP } from 'node:net';
import type { Grid } from '../crafting/recipes.js';
import { DailyChallengeLimitError, type GraphRepository } from '../repositories/graph.js';
import { challengeDetails, checkCrafting, createCustomChallenge, possibleResults, shareCode } from '../services/challenge.js';
import { dailyId, getOrCreateDailyChallenge, utcDate } from '../services/daily.js';
import { generateChallengeItems } from '../services/generate.js';

export type ChallengeOptions = { frontendUrl: string; minimumResults: number; now?: () => Date };
const itemId = { type: 'string', pattern: '^[a-z0-9_.-]+:[a-z0-9_./-]+$', maxLength: 128 };
const itemIds = { type: 'array', minItems: 7, maxItems: 7, uniqueItems: true, items: itemId };
const itemBody = {
  type: 'object', additionalProperties: false, required: ['items'], properties: { items: itemIds },
};
const notFound = { message: 'Challenge not found' };
const unknownItems = { message: 'Seven distinct existing Minecraft items are required' };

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
          itemId,
          { type: 'null' },
        ] },
      },
    },
  },
};

export function registerApi(app: FastifyInstance, graph: GraphRepository, options: ChallengeOptions) {
  const dailyInFlight = new Map<string, ReturnType<typeof getOrCreateDailyChallenge>>();
  app.get('/api/health', async (request, reply) => {
    try {
      await graph.ping();
      return { status: 'ok', neo4j: 'ok' };
    } catch (error) {
      request.log.error(error);
      return reply.code(503).send({ status: 'unavailable', neo4j: 'unavailable' });
    }
  });

  app.get('/api/challenges/daily', { exposeHeadRoute: false }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const date = utcDate(options.now?.() ?? new Date());
    const log = request.log.child({ date, challengeId: dailyId(date) });
    let pending = dailyInFlight.get(date);
    const shared = Boolean(pending);
    if (!pending) {
      pending = getOrCreateDailyChallenge(graph, date, options.minimumResults).finally(() => dailyInFlight.delete(date));
      dailyInFlight.set(date, pending);
    }
    try {
      const { challenge, created, generationMs } = await pending;
      if (challenge) {
        log.info({ outcome: shared ? 'shared' : created ? 'created' : 'found', totalResults: challenge.totalResults,
          generationMs }, 'Daily challenge loaded');
        return challenge;
      }
      log.warn({ generationMs }, 'No suitable Daily Challenge draft found');
    } catch (error) {
      log.error({ err: error }, 'Daily challenge loading failed');
    }
    return reply.code(503).send({ message: 'Daily challenge unavailable. Try again.' });
  });

  app.get<{ Querystring: { q?: string } }>('/api/items/search', {
    schema: { querystring: {
      type: 'object', additionalProperties: false,
      properties: { q: { type: 'string', maxLength: 80 } },
    } },
    config: { rateLimit: { max: 90 } },
  }, async ({ query }) => ({ items: await graph.search(query.q ?? '') }));

  app.post<{ Body: { exclude?: string[] } }>('/api/challenges/generate', {
    preValidation: async request => { request.body ??= {}; },
    schema: { body: {
      type: 'object', additionalProperties: false, properties: { exclude: itemIds },
    } },
    config: { rateLimit: { max: 20 } },
  }, async ({ body }, reply) => {
    const draft = await generateChallengeItems(graph, options.minimumResults, body.exclude);
    return draft ?? reply.code(503).send({ message: 'No suitable challenge found. Try again.' });
  });

  app.post<{ Body: { items: string[] } }>('/api/challenges/preview', {
    schema: { body: itemBody }, config: { rateLimit: { max: 60 } },
  }, async ({ body }, reply) => {
    const items = await graph.items(body.items);
    if (items.length !== 7) return reply.code(400).send(unknownItems);
    return { totalResults: (await possibleResults(graph, body.items)).size };
  });

  app.post<{ Body: { items: string[] } }>('/api/challenges', {
    schema: { body: itemBody }, config: { rateLimit: { max: 10 } },
  }, async (request, reply) => {
    const now = options.now?.() ?? new Date();
    const ip = isIP(request.ip) ? request.ip : request.socket.remoteAddress;
    if (!ip || !isIP(ip)) return reply.code(400).send({ message: 'Client IP unavailable' });
    let id: string | null;
    try {
      id = await createCustomChallenge(graph, request.body.items, ip, now);
    } catch (error) {
      if (!(error instanceof DailyChallengeLimitError)) throw error;
      const midnight = new Date(now);
      midnight.setUTCHours(24, 0, 0, 0);
      const seconds = Math.max(1, Math.ceil((midnight.getTime() - (options.now?.() ?? new Date()).getTime()) / 1000));
      return reply.header('Retry-After', seconds).code(429).send({
        code: 'DAILY_CHALLENGE_LIMIT', message: 'Daily limit of 10 custom challenges per IP reached.',
      });
    }
    if (!id) return reply.code(400).send(unknownItems);
    const shareUrl = new URL(`/challenge/${id}`, options.frontendUrl).href;
    return reply.code(201).send({ id, type: 'custom', shareCode: id, shareUrl });
  });

  app.get<{ Params: { code: string } }>('/api/challenges/:code', {
    config: { rateLimit: { max: 60 } },
  }, async ({ params }, reply) => {
    if (!shareCode.test(params.code)) return reply.code(404).send(notFound);
    const challenge = await challengeDetails(graph, params.code, 'custom');
    return challenge ?? reply.code(404).send(notFound);
  });

  app.post<{ Body: { challengeId: string; grid: Grid } }>('/api/crafting/check',
    { schema: checkSchema, config: { rateLimit: { max: 180 } } }, async ({ body }, reply) => {
      const challenge = await graph.challenge(body.challengeId);
      if (!challenge) return reply.code(404).send({ message: 'Challenge not found' });
      return checkCrafting(graph, challenge, body.grid);
    });
}
