'use client';

import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from 'react';
import type { DailyChallenge, Result } from '../lib/api';
import { ItemIcon } from './item-icon';
import { emptyGrid, useCrafting } from './use-crafting';

type Selection = { kind: 'item'; id: string } | { kind: 'slot'; index: number };
type HeldItem = {
  pointerId: number;
  source: Selection;
  id: string;
  x: number;
  y: number;
  shift: boolean;
  moving: boolean;
  painted: boolean;
};

function slotAt(x: number, y: number): number | undefined {
  const slot = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-grid-slot]');
  if (slot) return Number(slot.dataset.gridSlot);
}

export function Workbench({ challenge, onDiscover }: {
  challenge: DailyChallenge;
  onDiscover: (result: Result) => boolean;
}) {
  const [grid, setGrid] = useState(emptyGrid);
  const [autoCraft, setAutoCraft] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [selection, setSelection] = useState<Selection>();
  const heldItem = useRef<HeldItem | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<{ id: string; x: number; y: number; slot?: number }>();
  const { result, error, pending, retry } = useCrafting(challenge.id, grid);
  const hasItems = grid.some(Boolean);
  const outputName = result?.name ?? (pending ? 'Ověřuji…' : error ? 'Ověření selhalo' : hasItems ? 'Bez receptu' : 'Výsledek');
  const items = new Map(challenge.items.map(item => [item.id, item]));

  function clearGrid() {
    setGrid(emptyGrid());
    setSelection(undefined);
    setConfirmation('');
  }

  function confirmCraft(mode: 'manual' | 'automatic') {
    if (!result) return;
    const isNew = onDiscover(result);
    if (!isNew && mode === 'automatic') return;
    clearGrid();
    setConfirmation(isNew ? `Objeveno: ${result.name}.` : `${result.name} už jsi vyrobil dříve.`);
  }

  const autoConfirm = useEffectEvent(() => confirmCraft('automatic'));
  const dragging = Boolean(preview);
  useEffect(() => {
    if (autoCraft && result && !dragging) autoConfirm();
  }, [autoCraft, result, dragging]);

  function setSlot(index: number, id: string | null) {
    setConfirmation('');
    setGrid(previous => previous[index] === id ? previous :
      previous.map((current, slot) => slot === index ? id : current));
  }

  function remove(index: number) {
    setSlot(index, null);
    setSelection(undefined);
  }

  function place(index: number, source: Selection, drop = false) {
    if (source.kind === 'item') {
      setSlot(index, !drop && grid[index] === source.id ? null : source.id);
      return;
    }
    if (source.index === index) {
      if (!drop) remove(index);
      return;
    }
    setGrid(previous => {
      if (previous[source.index] === null) return previous;
      const next = [...previous];
      [next[index], next[source.index]] = [next[source.index], next[index]];
      return next;
    });
    setSelection(undefined);
  }

  function clickSlot(index: number, shift: boolean) {
    if (shift && grid[index]) {
      setSlot(index, null);
      if (selection?.kind === 'slot' && selection.index === index) setSelection(undefined);
      return;
    }
    if (selection) place(index, selection);
    else if (grid[index]) setSelection({ kind: 'slot', index });
  }

  function hold(event: PointerEvent<HTMLButtonElement>, source: Selection) {
    const id = source.kind === 'item' ? source.id : grid[source.index];
    if (!id || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    heldItem.current = {
      pointerId: event.pointerId, source, id, x: event.clientX, y: event.clientY,
      shift: event.shiftKey, moving: false, painted: false,
    };
  }

  function move(event: PointerEvent) {
    const held = heldItem.current;
    if (!held || event.pointerId !== held.pointerId) return;
    const x = event.clientX;
    const y = event.clientY;
    const distance = Math.hypot(x - held.x, y - held.y);
    if (!held.moving) {
      if (distance < 4) return;
      held.moving = true;
      suppressClick.current = true;
      setSelection(undefined);
    }

    const slot = slotAt(x, y);
    if (event.shiftKey) {
      // A fast mouse movement can cross several slots between pointer events.
      const steps = held.shift ? Math.max(1, Math.ceil(distance / 16)) : 1;
      const crossed = new Set<number>();
      for (let i = 1; i <= steps; i++) {
        const index = i === steps ? slot : slotAt(
          held.x + (x - held.x) * i / steps, held.y + (y - held.y) * i / steps);
        if (index !== undefined) crossed.add(index);
      }
      for (const index of crossed) setSlot(index, held.id);
      if (crossed.size) held.painted = true;
    }
    held.x = x;
    held.y = y;
    held.shift = event.shiftKey;
    setPreview({ id: held.id, x, y, slot });
  }

  function endDrag() {
    heldItem.current = null;
    setPreview(undefined);
  }

  function release(event: PointerEvent) {
    const held = heldItem.current;
    if (!held || event.pointerId !== held.pointerId || event.button !== 0) return;
    const slot = slotAt(event.clientX, event.clientY);
    if (held.moving && slot !== undefined) {
      if (event.shiftKey) setSlot(slot, held.id);
      else if (!held.painted) place(slot, held.source, true);
    }
    endDrag();
  }

  function cancelPointer(event: PointerEvent) {
    if (event.pointerId === heldItem.current?.pointerId) endDrag();
  }

  return (
    <section className="workbench" aria-labelledby="workbench-title"
      onPointerDownCapture={event => { if (event.isPrimary) suppressClick.current = false; }}
      onPointerMove={move} onPointerUp={release} onPointerCancel={cancelPointer}
      onLostPointerCapture={cancelPointer}
      onClickCapture={event => {
        if (suppressClick.current && event.detail > 0) {
          event.stopPropagation();
          suppressClick.current = false;
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          endDrag();
          setSelection(undefined);
        }
      }}>
      {preview && <span aria-hidden="true" className="drag-preview"
        style={{ left: preview.x + 8, top: preview.y + 8 }}>
        <ItemIcon item={items.get(preview.id)!} />
      </span>}
      <div className="panel-heading">
        <h2 id="workbench-title">Crafting stůl</h2>
        <button type="button" className="clear" disabled={!hasItems}
          onClick={clearGrid}>Vyčistit</button>
      </div>
      <div className="crafting-surface">
        <div className="crafting-area">
          <div className="slots grid grid-cols-3" role="group" aria-label="Crafting mřížka">
            {grid.map((id, index) => {
              const item = id ? items.get(id) : undefined;
              const active = selection?.kind === 'slot' && selection.index === index;
              return (
                <button key={index} type="button" className="slot"
                  data-grid-slot={index} data-over={preview?.slot === index} aria-pressed={active}
                  aria-label={`Slot ${index + 1} – ${item?.name ?? 'prázdný'}`}
                  title={item?.name}
                  onPointerDown={event => hold(event, { kind: 'slot', index })}
                  onClick={event => clickSlot(index, event.shiftKey)}
                  onContextMenu={event => { event.preventDefault(); remove(index); }}
                  onKeyDown={event => {
                    if (event.key === 'Delete' || event.key === 'Backspace') {
                      event.preventDefault();
                      remove(index);
                    }
                  }}>
                  {item && <ItemIcon item={item} />}
                </button>
              );
            })}
          </div>
          <span aria-hidden="true" className="craft-arrow" />
          <div className="craft-output">
            <button type="button" disabled={!result} className="slot output-slot"
              aria-label={result ? `Vyrobit ${result.name} ×${result.count}` : 'Výsledek craftingu'}
              onClick={() => confirmCraft('manual')}>
              {result && <><ItemIcon item={result} /><span className="output-count">{result.count}</span></>}
            </button>
            <p className="output-name" role="status">{outputName}</p>
            {error && <button type="button" className="retry" onClick={retry}>Ověřit znovu</button>}
          </div>
        </div>
        <p className="craft-feedback" role="status">{confirmation}</p>
        <label className="auto-craft">
          <input type="checkbox" checked={autoCraft} onChange={event => setAutoCraft(event.target.checked)} />
          Automaticky vyrábět nové předměty
        </label>
      </div>

      <div className="supplies">
        <div className="supplies-heading">
          <h3>Suroviny</h3>
          <span title="Neomezené množství">∞</span>
        </div>
        <div className="palette grid grid-cols-7" role="group" aria-label="Dostupné suroviny">
          {challenge.items.map(item => {
            const active = selection?.kind === 'item' && selection.id === item.id;
            return (
              <button key={item.id} type="button" className="slot palette-slot"
                aria-pressed={active} aria-label={item.name} title={item.name}
                onClick={() => setSelection(active ? undefined : { kind: 'item', id: item.id })}
                onPointerDown={event => hold(event, { kind: 'item', id: item.id })}>
                <ItemIcon item={item} />
              </button>
            );
          })}
        </div>
        <p className="controls">Surovinu přetáhni nebo ji vyber a klepni na slot. <kbd>Shift</kbd> při tažení vyplní víc slotů. <kbd>Shift</kbd> + kliknutí předmět odebere.</p>
      </div>
    </section>
  );
}
