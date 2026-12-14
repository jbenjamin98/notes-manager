import { useMemo, useState } from 'react'
import type { TaskItem } from '@shared/contract'
import { shortDate, todayIso } from '../format'
import CategoryIcon, { type CategoryKind } from './CategoryIcon'

type Stage = 'todo' | 'doing' | 'done'
export type BoardLanes = 'none' | 'priority' | 'project'

const COLUMNS: { stage: Stage; label: string }[] = [
  { stage: 'todo', label: 'To do' },
  { stage: 'doing', label: 'Doing' },
  { stage: 'done', label: 'Done' }
]
const PRIORITY_TONE: Record<string, string> = {
  High: 'bg-danger/10 text-danger',
  Medium: 'bg-warn/15 text-warn',
  Low: 'bg-hover text-muted'
}

const stageOf = (t: TaskItem): Stage => (t.status === 'completed' ? 'done' : t.stage)

function lanesFor(tasks: TaskItem[], by: BoardLanes): [string, TaskItem[]][] {
  if (by === 'none') return [['', tasks]]
  const m = new Map<string, TaskItem[]>()
  const put = (k: string, t: TaskItem): void => void m.set(k, [...(m.get(k) ?? []), t])
  for (const t of tasks) {
    if (by === 'priority') put(t.priority ?? 'No priority', t)
    else {
      // A project (or customer) is the high-level group; a task can sit in several.
      const groups = (t.entities ?? []).filter(
        (e) => e.category === 'project' || e.category === 'customer'
      )
      if (groups.length === 0) put('No project', t)
      else for (const g of groups) put(g.name, t)
    }
  }
  const order = (k: string): number =>
    by === 'priority'
      ? ['High', 'Medium', 'Low', 'No priority'].indexOf(k)
      : k.startsWith('No ')
        ? 1
        : 0
  return [...m.entries()].sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))
}

function Card({
  task,
  today,
  onOpenNote,
  onUpdate
}: {
  task: TaskItem
  today: string
  onOpenNote: (path: string) => void
  onUpdate: (id: string, patch: { priority?: TaskItem['priority']; stage?: Stage }) => void
}): React.JSX.Element {
  const stage = stageOf(task)
  const overdue = stage !== 'done' && task.due !== null && task.due < today
  const idx = COLUMNS.findIndex((c) => c.stage === stage)
  const nextPriority = (): TaskItem['priority'] =>
    task.priority === null
      ? 'High'
      : task.priority === 'High'
        ? 'Medium'
        : task.priority === 'Medium'
          ? 'Low'
          : null
  return (
    <li
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/task-id', task.id)}
      data-testid="board-card"
      className="card-modern cursor-grab space-y-1.5 p-2.5 text-sm active:cursor-grabbing"
    >
      <div className={stage === 'done' ? 'text-muted line-through' : ''}>{task.description}</div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          title="Click to change priority"
          onClick={() => onUpdate(task.id, { priority: nextPriority() })}
          className={`rounded-full px-2 py-0.5 ${PRIORITY_TONE[task.priority ?? ''] ?? 'bg-hover text-muted/70'}`}
        >
          {task.priority ?? 'No priority'}
        </button>
        {task.due && (
          <span className={overdue ? 'font-medium text-danger' : 'text-muted'}>
            {overdue ? 'Overdue · ' : ''}
            {task.due === today ? 'Today' : shortDate(task.due)}
          </span>
        )}
        {(task.entities ?? []).slice(0, 3).map((e) => (
          <span
            key={e.id}
            className="flex items-center gap-1 rounded-full bg-hover py-px pr-2 pl-0.5 text-muted"
          >
            <CategoryIcon kind={e.category as CategoryKind} size={14} />
            {e.name}
          </span>
        ))}
      </div>
      <div className="flex items-center gap-1 text-xs text-muted">
        <button
          onClick={() => onOpenNote(task.notePath)}
          className="min-w-0 flex-1 truncate text-left hover:text-accent hover:underline"
          title="Open the note this task came from"
        >
          {task.noteTitle}
        </button>
        <button
          aria-label="Move left"
          disabled={idx === 0}
          onClick={() => onUpdate(task.id, { stage: COLUMNS[idx - 1].stage })}
          className="rounded px-1 hover:bg-hover disabled:opacity-30"
        >
          ←
        </button>
        <button
          aria-label="Move right"
          disabled={idx === COLUMNS.length - 1}
          onClick={() => onUpdate(task.id, { stage: COLUMNS[idx + 1].stage })}
          className="rounded px-1 hover:bg-hover disabled:opacity-30"
        >
          →
        </button>
      </div>
    </li>
  )
}

/**
 * Kanban view of your tasks: To do, Doing, Done. Drag a card (or use the arrows) to move it,
 * click its priority to change it, and split the board into lanes by priority or project.
 */
export default function TaskBoard({
  tasks,
  lanes,
  onLanes,
  onOpenNote,
  onUpdate
}: {
  tasks: TaskItem[]
  lanes: BoardLanes
  onLanes: (l: BoardLanes) => void
  onOpenNote: (path: string) => void
  onUpdate: (id: string, patch: { priority?: TaskItem['priority']; stage?: Stage }) => void
}): React.JSX.Element {
  const today = todayIso()
  const [over, setOver] = useState<string | null>(null)
  const laneList = useMemo(() => lanesFor(tasks, lanes), [tasks, lanes])

  return (
    <div className="px-2" data-testid="task-board">
      <div className="mb-2 flex items-center gap-2 text-xs text-muted">
        <label htmlFor="board-lanes">Lanes</label>
        <select
          id="board-lanes"
          value={lanes}
          onChange={(e) => onLanes(e.target.value as BoardLanes)}
          className="rounded-md border border-line bg-field px-2 py-1 text-xs text-fg"
        >
          <option value="none">None</option>
          <option value="priority">Priority</option>
          <option value="project">Project / customer</option>
        </select>
      </div>
      {laneList.map(([lane, list]) => (
        <section key={lane || 'all'} className="mb-4">
          {lane && (
            <h2 className="px-1 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">
              {lane} <span className="tabular-nums">{list.length}</span>
            </h2>
          )}
          <div className="grid grid-cols-3 gap-3">
            {COLUMNS.map(({ stage, label }) => {
              const cards = list.filter((t) => stageOf(t) === stage)
              const key = `${lane}|${stage}`
              return (
                <div
                  key={stage}
                  data-testid={`board-col-${stage}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setOver(key)
                  }}
                  onDragLeave={() => setOver((o) => (o === key ? null : o))}
                  onDrop={(e) => {
                    e.preventDefault()
                    setOver(null)
                    const id = e.dataTransfer.getData('text/task-id')
                    const t = tasks.find((x) => x.id === id)
                    if (t && stageOf(t) !== stage) onUpdate(id, { stage })
                  }}
                  className={`min-h-24 rounded-xl border p-2 transition-colors ${
                    over === key ? 'border-accent bg-accent-soft' : 'border-line bg-field/50'
                  }`}
                >
                  <h3 className="mb-2 flex items-center px-1 text-xs font-semibold text-muted">
                    {label}
                    <span className="ml-auto rounded-full bg-hover px-1.5 tabular-nums">
                      {cards.length}
                    </span>
                  </h3>
                  <ul className="space-y-2">
                    {cards.map((t) => (
                      <Card
                        key={`${key}:${t.id}`}
                        task={t}
                        today={today}
                        onOpenNote={onOpenNote}
                        onUpdate={onUpdate}
                      />
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
