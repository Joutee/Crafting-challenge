import { connect } from './db.js';
import { GraphRepository } from './repositories/graph.js';
import { describeChallenge } from './services/challenge.js';
import { dailyId, findDailyChallenge, utcDate } from './services/daily.js';

const date = process.argv[2] ?? utcDate(new Date());
const parsed = new Date(date + 'T00:00:00Z');
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || utcDate(parsed) !== date) {
  console.error('Usage: npm run daily:check -- [YYYY-MM-DD]');
  process.exit(2);
}

const driver = connect();
try {
  const graph = new GraphRepository(driver);
  const challenge = await findDailyChallenge(graph, date);
  if (challenge) {
    const { hints, ...details } = await describeChallenge(graph, challenge);
    console.log(JSON.stringify({ found: true, ...details }, null, 2));
  } else {
    console.log(JSON.stringify({ found: false, id: dailyId(date), date }));
    process.exitCode = 1;
  }
} finally {
  await driver.close();
}
