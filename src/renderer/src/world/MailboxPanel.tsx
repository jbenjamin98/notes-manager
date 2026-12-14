import { useState } from 'react'
import ItemCard from './ItemCard'
import MailboxCapture from './MailboxCapture'
import type { WorldActions, WorldItem } from './types'

/** The mailbox: letters from the Action Center to read, and a slot to write a new task or note. */
export default function MailboxPanel({
  letters,
  actions,
  startOn,
  initialText,
  openId,
  onClose
}: {
  letters: WorldItem[]
  actions: WorldActions
  startOn: 'letters' | 'write'
  initialText: string
  openId: string | null
  onClose: () => void
}): React.JSX.Element {
  const [tab, setTab] = useState<'letters' | 'write'>(startOn)
  const [open, setOpen] = useState<string | null>(openId)
  const seg = (on: boolean): string =>
    `rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-sky-500/70 text-white' : 'text-white/70 hover:text-white'}`
  return (
    <aside
      className="absolute top-16 right-4 bottom-20 flex w-[min(24rem,44vw)] flex-col rounded-2xl border border-white/20 bg-black/70 p-3 text-white shadow-xl backdrop-blur"
      data-testid="mailbox-panel"
    >
      <div className="mb-2 flex items-center justify-between">
        <div
          role="group"
          aria-label="Mailbox"
          className="flex rounded-full border border-white/20 p-0.5"
        >
          <button
            aria-pressed={tab === 'letters'}
            className={seg(tab === 'letters')}
            onClick={() => setTab('letters')}
          >
            Letters{letters.length ? ` (${letters.length})` : ''}
          </button>
          <button
            aria-pressed={tab === 'write'}
            data-testid="mailbox-tab-write"
            className={seg(tab === 'write')}
            onClick={() => setTab('write')}
          >
            Write
          </button>
        </div>
        <button
          aria-label="Close mailbox"
          className="text-white/60 hover:text-white"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      {tab === 'letters' ? (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {letters.length === 0 && (
            <p className="text-sm text-white/60">No letters. Nothing needs you right now.</p>
          )}
          {letters.map((it) =>
            open === it.id ? (
              <ItemCard
                key={it.id}
                item={it}
                actions={actions}
                onDone={() => setOpen(null)}
                className="rounded-xl border border-sky-300/50 bg-white/10 p-3 text-xs"
              />
            ) : (
              <button
                key={it.id}
                onClick={() => setOpen(it.id)}
                className="block w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left text-xs hover:bg-white/10"
              >
                <span className="line-clamp-2 text-[13px]">{it.text}</span>
                <span className="text-[11px] text-white/50">{it.sourceLabel}</span>
              </button>
            )
          )}
        </div>
      ) : (
        <MailboxCapture
          initial={initialText}
          onCapture={actions.capture}
          onClose={onClose}
          className="text-white"
        />
      )}
    </aside>
  )
}
