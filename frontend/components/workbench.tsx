'use client';

import { Toast } from './toast';

import { useEffect, useEffectEvent, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { Challenge, Result } from '../lib/api';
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

export function Workbench({ challenge, onDiscover, children }: {
  challenge: Challenge;
  onDiscover: (result: Result) => 'duplicate' | 'new' | 'daily-complete';
  children?: ReactNode;
}) {
  const [grid, setGrid] = useState(emptyGrid);
  const [autoCraft, setAutoCraft] = useState(false);
  const [confirmation, setConfirmation] = useState<{ title: string; message: string; iconPath: string }>();
  const [selection, setSelection] = useState<Selection>();
  const heldItem = useRef<HeldItem | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<{ id: string; x: number; y: number; slot?: number }>();
  const { result, error, pending, retry } = useCrafting(challenge.id, grid);
  const hasItems = grid.some(Boolean);
  const outputName = result?.name ?? (pending ? 'Checking…' : error ? 'Check failed' : hasItems ? 'No recipe' : 'Result');
  const items = new Map(challenge.items.map(item => [item.id, item]));

  function clearGrid() {
    setGrid(emptyGrid());
    setSelection(undefined);
  }

  function confirmCraft(mode: 'manual' | 'automatic') {
    if (!result) return;
    const discovery = onDiscover(result);
    const isNew = discovery !== 'duplicate';
    if (!isNew && mode === 'automatic') return;
    clearGrid();
    if (discovery === 'daily-complete') {
      setConfirmation({ title: 'Daily challenge complete!', message: `${result.name} was your final discovery.`, iconPath: result.iconPath });
      return;
    }
    setConfirmation({ title: isNew ? 'New discovery!' : 'Already discovered',
      message: isNew ? result.name : `You already crafted ${result.name}.`, iconPath: result.iconPath });
  }

  const autoConfirm = useEffectEvent(() => confirmCraft('automatic'));
  const dragging = Boolean(preview);
  useEffect(() => {
    if (autoCraft && result && !dragging) autoConfirm();
  }, [autoCraft, result, dragging]);

  function setSlot(index: number, id: string | null, { onlyIfEmpty = false } = {}) {
    setGrid(previous => {
      const current = previous[index];
      if (current === id || (onlyIfEmpty && current !== null)) return previous;
      return previous.map((item, slot) => slot === index ? id : item);
    });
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
      for (const index of crossed) setSlot(index, held.id, { onlyIfEmpty: true });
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
      if (event.shiftKey) setSlot(slot, held.id, { onlyIfEmpty: true });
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
        <h2 id="workbench-title">Crafting Table</h2>
        <button type="button" className="clear" disabled={!hasItems}
          onClick={clearGrid}>Clear</button>
      </div>
      <div className="crafting-surface">
        <div className="crafting-area">
          <div className="slots grid grid-cols-3" role="group" aria-label="Crafting grid">
            {grid.map((id, index) => {
              const item = id ? items.get(id) : undefined;
              const active = selection?.kind === 'slot' && selection.index === index;
              return (
                <button key={index} type="button" className="slot"
                  data-grid-slot={index} data-over={preview?.slot === index} aria-pressed={active}
                  aria-label={`Slot ${index + 1} – ${item?.name ?? 'empty'}`}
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
              aria-label={result ? `Craft ${result.name} ×${result.count}` : 'Crafting result'}
              onClick={() => confirmCraft('manual')}>
              {result && <><ItemIcon item={result} /><span className="output-count">{result.count}</span></>}
            </button>
            <p className="output-name" role="status">{outputName}</p>
            {error && <Toast title="Recipe check failed" message="Try checking this recipe again." error>
              <button type="button" className="challenge-action" onClick={retry}>Try again</button>
            </Toast>}
          </div>
        </div>
        {confirmation && <Toast {...confirmation} transient onDismiss={() => setConfirmation(undefined)} />}
        <label className="auto-craft">
          <input type="checkbox" checked={autoCraft} onChange={event => setAutoCraft(event.target.checked)} />
          Auto-craft new items
        </label>
      </div>

      <div className="supplies">
        <h3 className="supplies-heading">Ingredients</h3>
        <div className="palette grid grid-cols-7" role="group" aria-label="Available ingredients">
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
        <p className="controls">Drag an ingredient or select it and click a slot. Hold <kbd>Shift</kbd> while dragging to fill empty slots only. <kbd>Shift</kbd>-click to remove an item.</p>
        {children}
      </div>
    </section>
  );
}
