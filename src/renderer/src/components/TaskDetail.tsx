import { useCallback, useEffect, useState } from 'react'
import type { TaskItem } from '../../../shared/contract'
import Modal from './Modal'
import SourceChip from './SourceChip'
import { STAGE_LABEL, stageOf, type Stage } from './taskStage'

export interface TaskPatch {
  priority?: TaskItem['priority']
  stage?: Stage
  due?: string | null
  people?: string[]
  description?: string
}

interface Detail {
  comments: { id: number; ts: string; body: string }[]
  events: { id: number; ts: string; kind: string; detail: string }[]
}

const EVENT_LABEL: Record<string, string> = {
  people: 'Related people',
  created: 'Added',
  status: 'Status',
  stage: 'Column',
  priority: 'Priority',
  due: 'Due date'
}

const stamp = (ts: string): string =>
  new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })

/**
 * One task opened up: its wording, status, priority, due date and owner (all kept in the task
 * table), where it came from, and a timestamped timeline of your comments and its history.
 */
export default function TaskDetail({
  task,
  onClose,
  onUpdate,
  onOpenNote,
  onFlash
}: {
  task: TaskItem
  onClose: () => void
  onUpdate: (id: string, patch: TaskPatch) => void
  onOpenNote: (path: string) => void
  onFlash: (m: string) => void
}): React.JSX.Element {
  const [detail, setDetail] = useState<Detail>({ comments: [], events: [] })
  const [draft, setDraft] = useState('')
  const [text, setText] = useState(task.description)
  const [person, setPerson] = useState('')
  const stage = stageOf(task)

  const load = useCallback(async () => {
    const r = await window.api.invoke('tasks:detail', { id: task.id })
    if (r.ok) setDetail(r.data)
  }, [task.id])

  // Reload when the task changes (the change that just happened shows up in the history).
  useEffect(() => {
    let live = true
    void window.api.invoke('tasks:detail', { id: task.id }).then((r) => {
      if (live && r.ok) setDetail(r.data)
    })
    return () => {
      live = false
    }
  }, [task.id, task.status, task.stage, task.priority, task.due, task.people, task.comments])

  const addComment = async (): Promise<void> => {
    const body = draft.trim()
    if (!body) return
    const r = await window.api.invoke('tasks:comment-add', { id: task.id, body })
    if (!r.ok) return onFlash(r.error.message)
    setDraft('')
    void load()
  }
  const removeComment = async (id: number): Promise<void> => {
    await window.api.invoke('tasks:comment-delete', { commentId: id })
    void load()
  }

  const timeline = [
    ...detail.comments.map((c) => ({ ...c, kind: 'comment' as const, key: `c${c.id}` })),
    ...detail.events.map((e) => ({ ...e, kind: e.kind, key: `e${e.id}` }))
  ].sort((a, b) => a.ts.localeCompare(b.ts))

  const field = 'rounded-md border border-line bg-field px-2 py-1 text-sm'
  return (
    <Modal label="Task" onClose={onClose} className="flex max-h-[85vh] w-[34rem] flex-col p-5">
      <textarea
        aria-label="Task"
        value={text}
        rows={2}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const t = text.trim()
          if (t && t !== task.description) onUpdate(task.id, { description: t })
          else setText(task.description)
        }}
        className="w-full resize-none rounded-lg bg-transparent text-base font-medium outline-none focus:bg-field"
      />
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted">
        <label className="flex flex-col gap-1">
          Status
          <select
            value={stage}
            onChange={(e) => onUpdate(task.id, { stage: e.target.value as Stage })}
            className={field}
          >
            {(Object.keys(STAGE_LABEL) as Stage[]).map((k) => (
              <option key={k} value={k}>
                {STAGE_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Priority
          <select
            value={task.priority ?? ''}
            onChange={(e) =>
              onUpdate(task.id, { priority: (e.target.value || null) as TaskItem['priority'] })
            }
            className={field}
          >
            <option value="">None</option>
            <option>High</option>
            <option>Medium</option>
            <option>Low</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Due
          <input
            type="date"
            value={task.due ?? ''}
            onChange={(e) => onUpdate(task.id, { due: e.target.value || null })}
            className={field}
          />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted">Related to</span>
        {(task.people ?? []).map((p) => (
          <span key={p} className="flex items-center gap-1 rounded-full bg-hover px-2 py-0.5">
            {p}
            <button
              aria-label={`Remove ${p}`}
              className="text-muted hover:text-danger"
              onClick={() =>
                onUpdate(task.id, { people: (task.people ?? []).filter((x) => x !== p) })
              }
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={person}
          onChange={(e) => setPerson(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && person.trim()) {
              onUpdate(task.id, { people: [...(task.people ?? []), person.trim()] })
              setPerson('')
            }
          }}
          placeholder="Add a person, Enter"
          aria-label="Add a related person"
          className="w-36 rounded-md border border-line bg-field px-2 py-0.5"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        {task.sourceId && task.sourceLabel && (
          <SourceChip id={task.sourceId} label={task.sourceLabel} onOpenNote={onOpenNote} />
        )}
        <button
          onClick={() => {
            onOpenNote(task.notePath)
            onClose()
          }}
          className="truncate hover:text-accent hover:underline"
          title="Open the note this task lives in"
        >
          In note: {task.noteTitle}
        </button>
      </div>

      <h3 className="mt-4 mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
        Comments and history
      </h3>
      <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1" aria-label="Timeline">
        {timeline.length === 0 && <li className="text-sm text-muted">Nothing yet.</li>}
        {timeline.map((x) =>
          x.kind === 'comment' ? (
            <li key={x.key} className="group rounded-lg bg-hover px-3 py-2 text-sm">
              <div className="flex items-center justify-between text-xs text-muted">
                <time dateTime={x.ts}>{stamp(x.ts)}</time>
                <button
                  onClick={() => void removeComment(Number(x.key.slice(1)))}
                  className="opacity-0 group-hover:opacity-100 hover:text-danger focus-visible:opacity-100"
                  aria-label="Delete comment"
                >
                  Delete
                </button>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap">{'body' in x ? x.body : ''}</p>
            </li>
          ) : (
            <li key={x.key} className="px-1 text-xs text-muted">
              <time dateTime={x.ts}>{stamp(x.ts)}</time> · {EVENT_LABEL[x.kind] ?? x.kind}
              {'detail' in x && x.detail ? `: ${x.detail}` : ''}
            </li>
          )
        )}
      </ol>
      <div className="mt-3 flex items-end gap-2">
        <textarea
          aria-label="Add a comment"
          placeholder="Add a comment (Ctrl+Enter to post)"
          value={draft}
          rows={2}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void addComment()
            }
          }}
          className={`${field} flex-1 resize-none`}
        />
        <button
          onClick={() => void addComment()}
          disabled={!draft.trim()}
          className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
        >
          Comment
        </button>
      </div>
    </Modal>
  )
}
