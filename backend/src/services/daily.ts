import { performance } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';
import type { GraphRepository } from '../repositories/graph.js';
import { describeChallenge } from './challenge.js';
import { generateChallengeItems } from './generate.js';

export const utcDate = (now: Date) => now.toISOString().slice(0, 10);
export const dailyId = (date: string) => `daily-${date}`;

export async function findDailyChallenge(graph: GraphRepository, date: string) {
  const challenge = await graph.challenge(dailyId(date));
  if (challenge && (challenge.type !== 'daily' || challenge.date !== date)) {
    throw new Error('Daily challenge has inconsistent type or date');
  }
  return challenge;
}

export async function getOrCreateDailyChallenge(graph: GraphRepository, date: string, minimumResults: number) {
  let challenge = await findDailyChallenge(graph, date);
  let created = false;
  let generationMs = 0;

  if (!challenge) {
    const start = performance.now();
    const draft = await generateChallengeItems(graph, minimumResults);
    generationMs = Math.round(performance.now() - start);
    if (!draft) return { challenge: null, created, generationMs };

    const outcome = await graph.create(dailyId(date), draft.items.map(item => item.id), date);
    if (outcome === 'invalid') throw new Error('Generated Daily Challenge has invalid offers');
    created = outcome === 'created';

    challenge = await findDailyChallenge(graph, date);
    // A competing write owns this date. Read its committed offers without modifying them.
    if (!created) {
      for (const delay of [25, 50] as const) {
        if (challenge) break;
        await setTimeout(delay);
        challenge = await findDailyChallenge(graph, date);
      }
    }
    if (!challenge) throw new Error('Committed Daily Challenge could not be loaded');
  }

  const details = await describeChallenge(graph, challenge);
  return { challenge: { ...details, maxDiscoverable: details.totalResults }, created, generationMs };
}
