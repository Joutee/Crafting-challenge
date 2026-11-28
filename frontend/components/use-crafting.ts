'use client';

import { useEffect, useState } from 'react';
import { checkGrid, type Grid, type Result } from '../lib/api';

export function emptyGrid(): Grid {
  return Array<null>(9).fill(null);
}

type Preview = { grid: Grid; result: Result | null; error: boolean };

export function useCrafting(challengeId: string, grid: Grid) {
  const [preview, setPreview] = useState<Preview>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (grid.every(id => id === null)) return;
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      try {
        const { result } = await checkGrid(challengeId, grid, controller.signal);
        if (!controller.signal.aborted) setPreview({ grid, result, error: false });
      } catch {
        if (!controller.signal.aborted) setPreview({ grid, result: null, error: true });
      }
    }, 120);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [challengeId, grid, attempt]);

  const current = preview?.grid === grid ? preview : undefined;
  return {
    result: current?.result ?? null,
    error: current?.error ?? false,
    pending: !current && grid.some(id => id !== null),
    retry: () => { setPreview(undefined); setAttempt(value => value + 1); },
  };
}
