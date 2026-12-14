import { useState } from 'react'
import { LOOK } from './look'
import type { WorldActions, WorldItem } from './types'

/** One insight or letter: what it says, where it came from, and what to do with it. */
export default function ItemCard({
  item,
  actions,
  onDone,
  className = 'w-72 rounded-2xl border border-white/20 bg-black/80 p-3 text-xs text-white shadow-xl backdrop-blur'
}: {
  item: WorldItem
  actions: WorldActions
  onDone: () => void
  className?: string
}): React.JSX.Element {
  const look = LOOK[item.kind]
  const todo = item.kind === 'ask' || item.kind === 'promise' || item.kind === 'action'
  const [busy, setBusy] = useState(false)
  const run = (f: () => Promise<void>, close = true): void => {
    setBusy(true)
    void f()
      .catch(() => undefined)
      .finally(() => {
        setBusy(false)
        if (close) onDone()
      })
  }
  const btn =
    'rounded-lg border border-white/25 bg-white/10 px-2 py-1 text-[11px] font-semibold hover:bg-white/20 disabled:opacity-50'
  return (
    <div className={className} data-testid="world-card">
      <div className="mb-1 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full" style={{ background: look.color }} />
        <span className="font-semibold">{look.label}</span>
        {item.filed === 'pending' && <mark className="rounded px-1 text-[10px]">Auto</mark>}
        <button
          aria-label="Close"
          className="ml-auto text-white/60 hover:text-white"
          onClick={onDone}
        >
          ✕
        </button>
      </div>
      <p className="text-[13px] leading-snug">{item.text}</p>
      <p className="mt-1 text-[11px] text-white/60">
        {item.sourceLabel}
        {item.due ? ` · due ${item.due}` : ''}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {item.filed ? (
          <>
            {item.filed === 'pending' && (
              <button
                className={btn}
                disabled={busy}
                onClick={() => run(() => actions.filedReviewed(item.id))}
              >
                Looks right
              </button>
            )}
            <button
              className={btn}
              disabled={busy}
              onClick={() => run(() => actions.filedUndo(item.id))}
            >
              Undo
            </button>
          </>
        ) : (
          <>
            <button
              className={btn}
              disabled={busy}
              onClick={() => run(() => actions.accept(item.id))}
            >
              {todo ? 'Add as task' : 'Keep'}
            </button>
            <button
              className={btn}
              disabled={busy}
              onClick={() => run(() => actions.dismiss(item.id))}
            >
              Not pertinent
            </button>
          </>
        )}
        <button
          className={btn}
          disabled={busy}
          onClick={() => run(() => actions.openSource(item.id), false)}
        >
          Open source
        </button>
      </div>
    </div>
  )
}
