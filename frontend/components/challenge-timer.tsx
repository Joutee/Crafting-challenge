'use client';

import { useEffect, useState } from 'react';
import { formatDuration } from '../lib/progress';

export function ChallengeTimer({ startedAt, complete, finishSeconds }: {
  startedAt: number;
  complete: boolean;
  finishSeconds: number | null;
}) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (complete) return;
    function update() {
      setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }
    update();
    const interval = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, [startedAt, complete]);

  return (
    <section className="challenge-time panel-heading" aria-labelledby="timer-title">
      <h2 id="timer-title">{complete ? 'Finish Time' : 'Challenge Time'}</h2>
      {complete ? (
        <span className="timer-value">{finishSeconds === null ? 'Not recorded' : formatDuration(finishSeconds)}</span>
      ) : (
        <span className="timer-value" role="timer" aria-label="Time since opening the challenge">{formatDuration(seconds)}</span>
      )}
    </section>
  );
}
