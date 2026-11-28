'use client';

import { useEffect, useState } from 'react';
import { getDaily, type DailyChallenge, type Item, type Result } from '../lib/api';
import { loadProgress, saveProgress } from '../lib/progress';
import { ItemIcon } from './item-icon';
import { ChallengeTimer } from './challenge-timer';
import { HintPanel } from './hint-panel';
import { Workbench } from './workbench';

function Game({ challenge }: { challenge: DailyChallenge }) {
  const [discovered, setDiscovered] = useState<Item[]>(() => loadProgress(challenge.id));
  const count = discovered.length;
  const total = challenge.totalResults;
  const complete = count >= total;

  useEffect(() => saveProgress(challenge.id, discovered), [challenge.id, discovered]);

  function discover({ id, name, iconPath }: Result) {
    if (discovered.some(item => item.id === id)) {
      return false;
    }
    setDiscovered(items => items.some(item => item.id === id) ? items : [...items, { id, name, iconPath }]);
    return true;
  }

  return (
    <>
      <header className="game-heading">
        <div className="challenge-hud">
          <span className="game-mode">Denní výzva</span>
          <ChallengeTimer challengeId={challenge.id} />
        </div>
        <h1>{challenge.title}</h1>
        <p>Kolik předmětů vyrobíš ze sedmi surovin?</p>
      </header>
      <div className="game-layout grid">
        <Workbench challenge={challenge} onDiscover={discover} />
        <aside className="discoveries" aria-labelledby="discoveries-title">
          <div className="panel-heading">
            <h2 id="discoveries-title">Objeveno</h2>
            <span className="progress-count" aria-label={`Objeveno ${count} z ${total}`}>{count} <span>/ {total}</span></span>
          </div>
          <progress aria-label="Postup výzvy" max={Math.max(1, total)} value={complete ? Math.max(1, total) : count} />
          {complete && <p className="complete">Výzva dokončena</p>}
          {count > 0 ? (
            <ul className="discovered-items">
              {discovered.map(item => <li key={item.id}><ItemIcon item={item} /><span>{item.name}</span></li>)}
            </ul>
          ) : <p className="empty">Vyrob první předmět a přidej ho do sbírky.</p>}
          {challenge.hints && <HintPanel hints={challenge.hints} discovered={discovered} />}
        </aside>
      </div>
    </>
  );
}

export function ChallengeGame() {
  const [challenge, setChallenge] = useState<DailyChallenge>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getDaily(controller.signal).then(value => {
      if (!controller.signal.aborted) setChallenge(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [attempt]);

  if (challenge) return <Game key={challenge.id} challenge={challenge} />;
  return (
    <div className="load-state" role="status">
      {error ? <>
        <p>Denní výzvu se nepodařilo načíst. Zkontroluj připojení k API.</p>
        <button type="button" className="clear" onClick={() => { setError(false); setAttempt(value => value + 1); }}>
          Zkusit znovu
        </button>
      </> : <p>Načítám denní výzvu…</p>}
    </div>
  );
}
