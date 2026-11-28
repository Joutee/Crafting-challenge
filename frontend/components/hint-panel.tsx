import type { Hint, Item } from '../lib/api';
import { ItemIcon } from './item-icon';

export function HintPanel({ hints, discovered }: { hints: Hint[]; discovered: Item[] }) {
  const discoveredIds = new Set(discovered.map(item => item.id));
  const remaining = hints.filter(hint => !discoveredIds.has(hint.id));

  return (
    <details className="hint-panel">
      <summary>Hints</summary>
      {remaining.length > 0 ? (
        <>
          <p>{remaining.length} of {hints.length} items left to discover.</p>
          <div className="hint-icons" tabIndex={0} role="region" aria-label="Silhouettes of undiscovered items">
            {remaining.map(hint => <span key={hint.id}><ItemIcon item={hint} /></span>)}
          </div>
        </>
      ) : <p>You’ve discovered every item.</p>}
    </details>
  );
}
