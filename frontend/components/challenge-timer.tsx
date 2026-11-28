'use client';

import { useEffect, useState } from 'react';
import { loadOrStartChallenge } from '../lib/progress';

export function ChallengeTimer({ challengeId }: { challengeId: string }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const start = loadOrStartChallenge(challengeId);
    function update() {
      setSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    }
    update();
    const interval = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, [challengeId]);

  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return (
    <span className="challenge-time">
      Čas výzvy <span role="timer" aria-label="Čas od otevření výzvy">
        {parts.map(part => String(part).padStart(2, '0')).join(':')}
      </span>
    </span>
  );
}
