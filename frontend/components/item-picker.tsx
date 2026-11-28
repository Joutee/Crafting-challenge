'use client';

import { Toast, Toaster } from './toast';

import { useEffect, useRef, useState } from 'react';
import { searchItems, type Item } from '../lib/api';
import { ItemIcon } from './item-icon';

type Props = {
  reserved: ReadonlySet<string>;
  onSelect: (item: Item) => void;
  onClose: () => void;
};

export function ItemPicker({ reserved, onSelect, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [showError, setShowError] = useState(false);
  const [result, setResult] = useState<{ query: string; items: Item[] | null }>();
  const current = result?.query === query ? result : undefined;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { items } = await searchItems(query, controller.signal);
        if (!controller.signal.aborted) setResult({ query, items });
      } catch {
        if (!controller.signal.aborted) {
          setResult({ query, items: null });
          setShowError(true);
        }
      }
    }, query ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <dialog ref={dialog} className="item-picker discoveries" aria-labelledby="item-picker-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}>
      <div className="picker-heading">
        <h2 id="item-picker-title">Choose an item</h2>
        <button type="button" className="challenge-action" onClick={onClose}>Close</button>
      </div>
      <label htmlFor="item-search">Search items</label>
      <input id="item-search" className="challenge-input" type="search" value={query}
        onChange={event => setQuery(event.target.value)} maxLength={80} autoFocus />
      {!current && <p role="status">Searching…</p>}
      <Toaster>
        {current?.items === null && showError && <Toast title="Item search failed" message="Edit your search to try again." error onDismiss={() => setShowError(false)} />}
      </Toaster>
      {current?.items?.length === 0 && <p role="status">No matching items.</p>}
      {!!current?.items?.length && (
        <ul className="picker-results">
          {current.items.map(item => {
            const taken = reserved.has(item.id);
            return <li key={item.id}>
              <button type="button" disabled={taken} onClick={() => onSelect(item)}>
                <ItemIcon item={item} /><span>{item.name}</span>
                {taken && <small>Already selected</small>}
              </button>
            </li>;
          })}
        </ul>
      )}
    </dialog>
  );
}
