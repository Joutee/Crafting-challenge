import type { Hint, Item } from '../lib/api';
import { ItemIcon } from './item-icon';

export function HintPanel({ hints, discovered }: { hints: Hint[]; discovered: Item[] }) {
  const discoveredIds = new Set(discovered.map(item => item.id));
  const remaining = hints.filter(hint => !discoveredIds.has(hint.id));

  return (
    <details className="hint-panel">
      <summary>Nápověda</summary>
      {remaining.length > 0 ? (
        <>
          <p>Zbývá objevit {remaining.length} z {hints.length} předmětů.</p>
          <div className="hint-icons" aria-hidden="true">
            {remaining.map(hint => <span key={hint.id}><ItemIcon item={hint} /></span>)}
          </div>
        </>
      ) : <p>Všechny předměty už máš objevené.</p>}
    </details>
  );
}
