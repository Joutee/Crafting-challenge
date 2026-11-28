'use client';

import { Toast } from './toast';

import { useEffect, useState } from 'react';
import { ApiError, createChallenge, generateChallenge, previewChallenge, type Item, type SharedChallenge } from '../lib/api';
import { ItemIcon } from './item-icon';
import { ItemPicker } from './item-picker';
import { ChallengeShare } from './challenge-share';

type EditorDraft = { items: Item[]; totalResults: number | null };

export function ChallengeEditor() {
  const [draft, setDraft] = useState<EditorDraft>();
  const [busy, setBusy] = useState<'generate' | 'create' | undefined>('generate');
  const [generation, setGeneration] = useState<{ exclude?: string[] }>({});
  const [slot, setSlot] = useState<number>();
  const [error, setError] = useState('');
  const [noRecipes, setNoRecipes] = useState(false);
  const [previewError, setPreviewError] = useState<EditorDraft>();
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [shared, setShared] = useState<SharedChallenge>();

  useEffect(() => {
    if (!draft || draft.totalResults !== null || shared) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { totalResults } = await previewChallenge(draft.items.map(item => item.id), controller.signal);
        if (!controller.signal.aborted) {
          setDraft(current => current === draft ? { ...draft, totalResults } : current);
          setNoRecipes(totalResults === 0);
        }
      } catch {
        if (!controller.signal.aborted) {
          setPreviewError(draft);
          setError('Could not calculate craftable items.');
        }
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [draft, previewAttempt, shared]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    generateChallenge(generation.exclude, signal).then(nextDraft => {
      if (!signal.aborted) setDraft(nextDraft);
    }).catch(error => {
      if (!signal.aborted) setError(error instanceof ApiError && error.status === 429
        ? 'Too many requests. Wait a minute and try again.'
        : 'Could not generate a challenge. Try again.');
    }).finally(() => {
      if (!signal.aborted) setBusy(undefined);
    });
    return () => controller.abort();
  }, [generation]);

  function generate() {
    setNoRecipes(false);
    setBusy('generate');
    setError('');
    setGeneration({ exclude: draft?.items.map(item => item.id) });
  }

  function replace(item: Item) {
    if (!draft || slot === undefined || draft.items.some((value, index) => index !== slot && value.id === item.id)) return;
    if (draft.items[slot].id !== item.id) {
      setError('');
      setNoRecipes(false);
      setDraft({ items: draft.items.map((value, index) => index === slot ? item : value), totalResults: null });
    }
    setSlot(undefined);
  }

  async function share() {
    if (!draft) return;
    setBusy('create');
    setNoRecipes(false);
    setError('');
    try {
      setShared(await createChallenge(draft.items.map(item => item.id)));
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        setError(error.code === 'DAILY_CHALLENGE_LIMIT'
          ? 'Players sharing this IP address have reached the daily limit for creating challenges. Try again after midnight UTC.'
          : 'Too many requests. Wait a minute and try again.');
      } else {
        setError('Could not create the challenge. Try again.');
      }
    } finally {
      setBusy(undefined);
    }
  }

  if (shared && draft) return <ChallengeShare challenge={shared} items={draft.items} />;

  return (
    <section className="workbench challenge-panel" aria-label="Challenge editor">
      <p>Select any slot to replace its item, or reroll all seven.</p>
      <ul className="editor-slots" aria-label="Challenge items">
        {(draft?.items ?? Array<null>(7).fill(null)).map((item, index) => (
          <li key={index}>
            <button type="button" className="slot" data-item-id={item?.id}
              aria-label={item ? `Replace ${item.name} in slot ${index + 1}` : `Empty slot ${index + 1}`}
              onClick={() => setSlot(index)} disabled={!!busy || !item}>
              {item && <ItemIcon item={item} />}
            </button>
            {item && <span>{item.name}</span>}
          </li>
        ))}
      </ul>
      <div className="editor-feedback" role="status">
        {busy === 'generate' ? 'Generating…' : draft && (
          draft.totalResults === null
            ? (previewError === draft ? 'Craftable items unavailable' : 'Calculating craftable items…')
            : <strong>{draft.totalResults} craftable {draft.totalResults === 1 ? 'item' : 'items'}</strong>
        )}
      </div>
      {noRecipes && <Toast title="No matching recipes" message="You can still share this challenge." onDismiss={() => setNoRecipes(false)} />}
      {draft && previewError === draft && <button type="button" className="challenge-action" onClick={() => {
        setError('');
        setPreviewError(undefined);
        setPreviewAttempt(value => value + 1);
      }}>Retry preview</button>}
      {error && <Toast title="Challenge editor" message={error} error onDismiss={() => setError('')} />}
      <div className="editor-actions">
        <button type="button" className="challenge-action" disabled={!!busy} onClick={generate}>
          Generate Challenge
        </button>
        <button type="button" className="challenge-action" disabled={!!busy || !draft} onClick={generate}>
          Reroll
        </button>
        <button type="button" className="challenge-action primary" disabled={!!busy || !draft} onClick={() => void share()}>
          {busy === 'create' ? 'Creating…' : 'Create & Share'}
        </button>
      </div>
      {draft && slot !== undefined && (
        <ItemPicker reserved={new Set(draft.items.filter((_, index) => index !== slot).map(item => item.id))}
          onSelect={replace} onClose={() => setSlot(undefined)} />
      )}
    </section>
  );
}
