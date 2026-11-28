'use client';

import { Toast } from './toast';

import Link from 'next/link';
import { useRef, useState, type RefObject } from 'react';
import { challengePath, type Item, type SharedChallenge } from '../lib/api';
import { ItemIcon } from './item-icon';

export function ChallengeShare({ challenge, items }: { challenge: SharedChallenge; items: Item[] }) {
  const linkInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ title: string; message: string; error?: boolean }>();

  async function copy(input: RefObject<HTMLInputElement | null>, label: string) {
    const field = input.current;
    if (!field) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(field.value);
      copied = true;
    } catch {
      field.focus();
      field.select();
      try { copied = document.execCommand('copy'); } catch { /* The text remains selected for manual copying. */ }
    }
    setNotice(copied
      ? { title: 'Copied to clipboard', message: `${label} copied.` }
      : { title: 'Copy manually', message: `Copy the selected ${label.toLowerCase()} manually.`, error: true });
  }

  return (
    <section className="workbench challenge-panel" aria-labelledby="share-heading">
      <h2 id="share-heading">Share Your Challenge</h2>
      <ul className="editor-slots" aria-label="Shared items">
        {items.map(item => <li key={item.id}>
          <div className="slot"><ItemIcon item={item} /></div><span>{item.name}</span>
        </li>)}
      </ul>
      <div className="share-fields">
        <label htmlFor="share-code">Challenge code</label>
        <div className="share-field">
          <input id="share-code" className="challenge-input" ref={codeInput} value={challenge.shareCode} readOnly />
          <button type="button" className="challenge-action" onClick={() => void copy(codeInput, 'Code')}>Copy Code</button>
        </div>
        <label htmlFor="share-link">Public link</label>
        <div className="share-field">
          <input id="share-link" className="challenge-input" ref={linkInput} value={challenge.shareUrl} readOnly />
          <button type="button" className="challenge-action" onClick={() => void copy(linkInput, 'Link')}>Copy Link</button>
        </div>
      </div>
      <div className="editor-actions">
        <Link className="challenge-action primary" href={challengePath(challenge.shareCode)}>Play Challenge</Link>
        {notice && <Toast {...notice} iconPath="/icons/minecraft_paper.png" transient={!notice.error} onDismiss={() => setNotice(undefined)} />}
      </div>
    </section>
  );
}
