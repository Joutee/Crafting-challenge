'use client';

import { Toast } from './toast';

import { useEffect, useState } from 'react';

export function DailyChallengeNotice({ date, loading, failed, onLoad }: {
  date: string;
  loading: boolean;
  failed: boolean;
  onLoad: () => void;
}) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let timeout: number;
    function checkDate() {
      window.clearTimeout(timeout);
      const now = new Date();
      const newerDay = now.toISOString().slice(0, 10) > date;
      setAvailable(newerDay);
      if (newerDay) return;

      const midnight = new Date(now);
      midnight.setUTCHours(24, 0, 0, 0);
      timeout = window.setTimeout(checkDate, Math.min(midnight.getTime() - now.getTime(), 60_000));
    }

    checkDate();
    document.addEventListener('visibilitychange', checkDate);
    window.addEventListener('focus', checkDate);
    window.addEventListener('pageshow', checkDate);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', checkDate);
      window.removeEventListener('focus', checkDate);
      window.removeEventListener('pageshow', checkDate);
    };
  }, [date]);

  if (!available) return null;
  return (
    <Toast title="New Daily Challenge available" iconPath="/icons/minecraft_clock.png"
      error={failed} message={failed ? 'Could not load the new challenge. Try again.' : undefined}>
      <button className="challenge-action primary" type="button" disabled={loading} onClick={onLoad}>
        {loading ? 'Loading…' : 'Load new challenge'}
      </button>
    </Toast>
  );
}
