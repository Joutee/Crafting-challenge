'use client';

import { Toast } from './toast';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, challengePath, getChallenge } from '../lib/api';

export function JoinChallenge() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const challenge = await getChallenge(code.trim());
      router.push(challengePath(challenge.id));
    } catch (error) {
      setError(error instanceof ApiError && error.status === 404
        ? 'That challenge code was not found.'
        : 'Could not check the code. Try again.');
      setBusy(false);
    }
  }

  return (
    <form className="workbench challenge-panel join-panel" onSubmit={join}>
      <label htmlFor="challenge-code">Challenge code</label>
      <input id="challenge-code" className="challenge-input" value={code} onChange={event => {
        setCode(event.target.value);
        setError('');
      }} maxLength={80} disabled={busy} required spellCheck={false} autoCapitalize="none" autoComplete="off" />
      <button type="submit" className="challenge-action primary" disabled={busy || !code.trim()}>
        {busy ? 'Checking…' : 'Join Challenge'}
      </button>
      {error && <Toast title="Could not join challenge" message={error} error onDismiss={() => setError('')} />}
    </form>
  );
}
