'use client';

import { useEffect, useState } from 'react';
import { ApiError, getChallenge, getDaily, type Challenge, type Item, type Result } from '../lib/api';
import { formatDuration, loadFinishSeconds, loadOrStartChallenge, loadProgress, recordFinishSeconds, saveProgress } from '../lib/progress';
import { ItemIcon } from './item-icon';
import { ChallengeTimer } from './challenge-timer';
import { DailyChallengeNotice } from './daily-challenge-status';
import { HintPanel } from './hint-panel';
import { Workbench } from './workbench';
import { Toast } from './toast';
import Link from 'next/link';

function Game({ challenge, loading, failed, onReload }: {
  challenge: Challenge;
  loading: boolean;
  failed: boolean;
  onReload: () => void;
}) {
  const [discovered, setDiscovered] = useState<Item[]>(() => loadProgress(challenge.id));
  const [startedAt] = useState(() => loadOrStartChallenge(challenge.id));
  const [finishSeconds, setFinishSeconds] = useState(() => loadFinishSeconds(challenge.id));
  const count = discovered.length;
  const total = challenge.totalResults;
  const complete = count >= total;
  const dailyDate = challenge.type === 'daily' ? challenge.date : null;

  const dailyComplete = challenge.type === 'daily' && total > 0 && complete;

  useEffect(() => saveProgress(challenge.id, discovered), [challenge.id, discovered]);

  function discover({ id, name, iconPath }: Result) {
    if (discovered.some(item => item.id === id)) {
      return 'duplicate';
    }
    setDiscovered(items => items.some(item => item.id === id) ? items : [...items, { id, name, iconPath }]);
    if (challenge.type === 'daily' && count + 1 === total) {
      setFinishSeconds(recordFinishSeconds(challenge.id, startedAt));
      return 'daily-complete';
    }
    return 'new';
  }

  return (
    <>
      <header className="game-heading">
        <h1>{challenge.title}</h1>
        {dailyComplete ? (
          <div className="daily-finish">
            <span className="finish-emblem"><ItemIcon item={{ iconPath: '/icons/minecraft_nether_star.png' }} /></span>
            <div className="finish-copy">
              <h2>Daily challenge complete!</h2>
              <p>{total === 1 ? 'You discovered the only item.' : `You discovered all ${total} items.`}
                {finishSeconds !== null && <> Finished in <strong>{formatDuration(finishSeconds)}</strong>.</>}
              </p>
            </div>
          </div>
        ) : <p>How many items can you craft with seven ingredients?</p>}
        {dailyDate && <DailyChallengeNotice date={dailyDate} loading={loading} failed={failed} onLoad={onReload} />}
      </header>
      <div className="game-layout grid">
        <Workbench challenge={challenge} onDiscover={discover}>
          {challenge.hints && <HintPanel hints={challenge.hints} discovered={discovered} />}
        </Workbench>
        <div className="discoveries-column">
          <ChallengeTimer startedAt={startedAt} complete={dailyComplete} finishSeconds={finishSeconds} />
          <aside className="discoveries" aria-labelledby="discoveries-title">
            <div className="panel-heading">
              <h2 id="discoveries-title">Discovered Items</h2>
              <span className="progress-count" aria-label={`Discovered ${count} of ${total}`}>{count} <span>/ {total}</span></span>
            </div>
            <progress aria-label="Challenge progress" max={Math.max(1, total)} value={complete ? Math.max(1, total) : count} />
            {complete && !dailyComplete && <p className="complete">Challenge complete</p>}
            {count > 0 ? (
              <ul className="discovered-items" tabIndex={0} aria-labelledby="discoveries-title">
                {discovered.map(item => <li key={item.id}><ItemIcon item={item} /><span>{item.name}</span></li>)}
              </ul>
            ) : <p className="empty">Craft your first item to add it to your collection.</p>}
          </aside>
        </div>
      </div>
    </>
  );
}

export function ChallengeGame({ code }: { code?: string }) {
  const [challenge, setChallenge] = useState<Challenge>();
  const [error, setError] = useState<'missing' | 'network'>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const load = code ? getChallenge(code, controller.signal) : getDaily(controller.signal);
    load.then(value => {
      if (!controller.signal.aborted) setChallenge(value);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof ApiError && error.status === 404 ? 'missing' : 'network');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [attempt, code]);

  function reload() {
    setError(undefined);
    setLoading(true);
    setAttempt(value => value + 1);
  }

  if (challenge) {
    return <Game key={challenge.id} challenge={challenge} loading={loading} failed={!!error} onReload={reload} />;
  }
  if (error) {
    return (
      <Toast title="Challenge unavailable" error
        message={error === 'missing' ? 'That challenge code was not found.' : 'Could not load the challenge.'}>
        {error === 'network'
          ? <button type="button" className="challenge-action" onClick={reload}>Try again</button>
          : <Link className="challenge-action" href="/join">Enter another code</Link>}
      </Toast>
    );
  }
  return <div className="load-state" role="status">Loading challenge…</div>;
}
