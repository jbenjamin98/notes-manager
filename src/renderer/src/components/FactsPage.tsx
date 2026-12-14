import { useCallback, useEffect, useMemo, useState } from 'react'
import { buildReview, type ActionItem } from '@shared/actionFeed'
import type { FiledItem } from '@shared/contract'
import { useNow } from '../hooks'
import ActionCard from './ActionCard'
import EmptyState from './EmptyState'

const GROUPS: { title: string; hint: string; kinds: string[] }[] = [
  { title: 'Decisions', hint: 'Choices that were made or agreed.', kinds: ['decision'] },
  { title: 'Changes', hint: 'Dates, scope or plans that moved.', kinds: ['change'] },
  { title: 'Facts', hint: 'Roles and relationships: who owns or sponsors what.', kinds: ['fact'] }
]

/**
 * Decisions, changes and facts pulled from meetings, email and chat. There is nothing to do about
 * them, so they are not in the Action Center: keep the ones worth remembering (they are written
 * into the note) and mark the rest not pertinent.
 */
export default function FactsPage({
  onFlash,
  embedded = false
}: {
  onFlash: (m: string, undo?: () => void) => void
  /** Shown inside the Action Center, which supplies the page heading. */
  embedded?: boolean
}): React.JSX.Element {
  const [items, setItems] = useState<ActionItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filed, setFiled] = useState<FiledItem[]>([])
  const now = useNow()

  const load = useCallback(() => {
    void window.api.invoke('inbox:list').then((r) => {
      setFailed(!r.ok)
      setItems(buildReview(r.ok ? r.data : []))
    })
    void window.api.invoke('inbox:filed').then((r) => setFiled(r.ok ? r.data : []))
  }, [])
  const review = (id: string, undo: boolean): void => {
    void window.api.invoke(undo ? 'inbox:filed-undo' : 'inbox:filed-reviewed', { id }).then(() => {
      load()
      onFlash(undo ? 'Taken out of the note.' : 'Marked as reviewed.')
    })
  }
  useEffect(() => {
    load()
    const off = window.api.on('assistant:changed', load)
    return off
  }, [load])

  const groups = useMemo(
    () =>
      GROUPS.map((g) => ({
        ...g,
        items: (items ?? []).filter((i) => i.kind === 'insight' && g.kinds.includes(i.insight.kind))
      })).filter((g) => g.items.length > 0),
    [items]
  )

  return (
    <div
      className={`h-full overflow-y-auto ${embedded ? 'pb-6' : 'px-6 py-5'}`}
      data-testid="facts-page"
    >
      <div className="mx-auto w-full max-w-3xl">
        {!embedded && (
          <h1 className="text-2xl font-semibold tracking-tight">Decisions &amp; Facts</h1>
        )}
        <p className={`mt-1 mb-4 text-xs text-muted`}>
          From meetings: keep the useful ones (they are saved into the note) and mark the rest not
          pertinent. Email and chat are filed for you above.
        </p>
        {filed.length > 0 && (
          <section className="mb-6" data-testid="filed-auto">
            <h2 className="mb-0.5 flex items-center gap-2 text-sm font-semibold">
              Filed automatically
              <span className="rounded-full bg-hover px-1.5 text-xs font-normal tabular-nums text-muted">
                {filed.filter((f) => f.state === 'pending').length} to look at
              </span>
            </h2>
            <p className="mb-2 text-xs text-muted">
              Knowledge from email and chat goes straight into your notes, marked{' '}
              <mark className="rounded px-1">Auto</mark>. Edit or delete the line in the note, or
              clear the mark when it looks right.
            </p>
            <ul className="space-y-1.5">
              {filed.map((f) => (
                <li
                  key={f.id}
                  className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div>
                      {f.state === 'pending' && (
                        <mark className="mr-1 rounded px-1 text-xs">Auto</mark>
                      )}
                      <span className="text-xs font-semibold capitalize text-muted">
                        {f.kind}:{' '}
                      </span>
                      {f.text}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-muted">
                      {f.sourceLabel} · in {f.path.split('/').pop()?.replace(/\.md$/, '')}
                    </div>
                  </div>
                  {f.state === 'pending' && (
                    <button
                      className="rounded-md px-2 py-1 text-xs hover:bg-hover"
                      onClick={() => review(f.id, false)}
                    >
                      Looks right
                    </button>
                  )}
                  <button
                    className="rounded-md px-2 py-1 text-xs text-muted hover:bg-hover"
                    onClick={() => review(f.id, true)}
                  >
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {items === null ? (
          <p className="text-sm text-muted">Looking…</p>
        ) : failed ? (
          <EmptyState
            tone="error"
            icon="⚠️"
            title="Could not load decisions and facts"
            body="Something went wrong reading what was found in your meetings and mail."
            action={{ label: 'Try Again', onClick: load }}
          />
        ) : groups.length === 0 ? (
          <EmptyState
            title="Nothing to review"
            body="New decisions, changes and facts appear here as your meetings and mail are read."
          />
        ) : (
          groups.map((g) => (
            <section key={g.title} className="mb-5">
              <h2 className="mb-0.5 flex items-center gap-2 text-sm font-semibold">
                {g.title}
                <span className="rounded-full bg-hover px-1.5 text-xs font-normal tabular-nums text-muted">
                  {g.items.length}
                </span>
              </h2>
              <p className="mb-2 text-xs text-muted">{g.hint}</p>
              <ul className="space-y-2">
                {g.items.map((i) => (
                  <ActionCard key={i.key} item={i} now={now} onChanged={load} onFlash={onFlash} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
