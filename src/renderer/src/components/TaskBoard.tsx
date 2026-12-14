import { useMemo, useState } from 'react'
import type { TaskItem } from '@shared/contract'
import { shortDate, todayIso } from '../format'
import { STAGE_LABEL, stageOf, type Stage } from './taskStage'
import CategoryIcon, { type CategoryKind } from './CategoryIcon'

export type BoardLanes = 'none' | 'priority' | 'project'

/** The main flow, left to right. Blocked and Closed are separate pools, not steps in the flow. */
const COLUMNS: { stage: Stage; label: string }[] = [
  { stage: 'todo', label: 'To do' },
  { stage: 'doing', label: 'In progress' },
  { stage: 'review', label: 'In review' },
  { stage: 'done', label: 'Done' }
]
const PRIORITY_TONE: Record<string, string> = {
  High: 'bg-danger/10 text-danger',
  Medium: 'bg-warn/15 text-warn',
  Low: 'bg-hover text-muted'
}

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
  onOpenTask,
  onUpdate
}: {
  task: TaskItem
  today: string
  onOpenTask: (id: string) => void
  onOpenNote: (path: string) => void
  onUpdate: (id: string, patch: { priority?: TaskItem['priority']; stage?: Stage }) => void
}): React.JSX.Element {
  const stage = stageOf(task)
  const overdue = stage !== 'done' && stage !== 'canceled' && task.due !== null && task.due < today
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
      <button
        onClick={() => onOpenTask(task.id)}
        title="Open the task: comments and history"
        className={`block w-full text-left hover:text-accent ${stage === 'done' || stage === 'canceled' ? 'text-muted line-through' : ''}`}
      >
        {task.description}
        {(task.comments ?? 0) > 0 && (
          <span className="ml-2 text-xs text-muted no-underline" aria-label="Comments">
            💬 {task.comments}
          </span>
        )}
      </button>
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
        <select
          aria-label="Status"
          value={stage}
          onChange={(e) => onUpdate(task.id, { stage: e.target.value as Stage })}
          className="rounded border border-line bg-field px-1 py-0.5 text-xs text-fg"
        >
          {(Object.keys(STAGE_LABEL) as Stage[]).map((k) => (
            <option key={k} value={k}>
              {STAGE_LABEL[k]}
            </option>
          ))}
        </select>
      </div>
    </li>
  )
}

/**
 * Kanban view of your tasks: To do, Doing, Done. Drag a card (or use the arrows) to move it,
 * click its priority to change it, and split the board into lanes by priority or project.
 */
/** A drop target that holds cards. */
function Pool({
  id,
  stage,
  tasks,
  className,
  children,
  over,
  setOver,
  onUpdate
}: {
  id: string
  stage: Stage
  tasks: TaskItem[]
  className: string
  children: React.ReactNode
  over: string | null
  setOver: (k: string | null) => void
  onUpdate: (id: string, patch: { stage: Stage }) => void
}): React.JSX.Element {
  return (
    <div
      data-testid={`board-col-${stage}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(id)
      }}
      onDragLeave={() => setOver(over === id ? null : over)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(null)
        const tid = e.dataTransfer.getData('text/task-id')
        const t = tasks.find((x) => x.id === tid)
        if (t && stageOf(t) !== stage) onUpdate(tid, { stage })
      }}
      className={`${className} ${over === id ? 'border-accent bg-accent-soft' : ''}`}
    >
      {children}
    </div>
  )
}

/**
 * Kanban view of your tasks. The flow is To do, In progress, In review, Done. Blocked tasks sit in
 * their own pool above the flow and canceled ones in a Closed area below it. Drag a card (or use
 * its status menu) to move it; the change is written to the task's line in its note. Lanes split
 * the flow by priority or project.
 */
export default function TaskBoard({
  tasks,
  lanes,
  onLanes,
  onOpenNote,
  onOpenTask,
  onUpdate
}: {
  tasks: TaskItem[]
  lanes: BoardLanes
  onLanes: (l: BoardLanes) => void
  onOpenTask: (id: string) => void
  onOpenNote: (path: string) => void
  onUpdate: (id: string, patch: { priority?: TaskItem['priority']; stage?: Stage }) => void
}): React.JSX.Element {
  const today = todayIso()
  const [over, setOver] = useState<string | null>(null)
  const [closedOpen, setClosedOpen] = useState(false)
  const blocked = useMemo(() => tasks.filter((t) => stageOf(t) === 'blocked'), [tasks])
  const closed = useMemo(() => tasks.filter((t) => stageOf(t) === 'canceled'), [tasks])
  const flow = useMemo(
    () => tasks.filter((t) => stageOf(t) !== 'blocked' && stageOf(t) !== 'canceled'),
    [tasks]
  )
  const laneList = useMemo(() => lanesFor(flow, lanes), [flow, lanes])
  const card = (t: TaskItem, key: string): React.JSX.Element => (
    <Card
      key={key}
      task={t}
      today={today}
      onOpenNote={onOpenNote}
      onOpenTask={onOpenTask}
      onUpdate={onUpdate}
    />
  )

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

      <Pool
        id="blocked"
        stage="blocked"
        tasks={tasks}
        over={over}
        setOver={setOver}
        onUpdate={onUpdate}
        className="mb-4 rounded-xl border border-danger/30 bg-danger/5 p-2 transition-colors"
      >
        <h3 className="mb-2 flex items-center px-1 text-xs font-semibold text-danger">
          Blocked
          <span className="ml-auto rounded-full bg-danger/10 px-1.5 tabular-nums">
            {blocked.length}
          </span>
        </h3>
        {blocked.length === 0 ? (
          <p className="px-1 pb-1 text-xs text-muted">
            Nothing is stuck. Drop a card here when it is waiting on something.
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {blocked.map((t) => card(t, `blocked:${t.id}`))}
          </ul>
        )}
      </Pool>

      {laneList.map(([lane, list]) => (
        <section key={lane || 'all'} className="mb-4">
          {lane && (
            <h2 className="px-1 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">
              {lane} <span className="tabular-nums">{list.length}</span>
            </h2>
          )}
          <div className="grid grid-cols-4 gap-3">
            {COLUMNS.map(({ stage, label }) => {
              const cards = list.filter((t) => stageOf(t) === stage)
              const id = `${lane}|${stage}`
              return (
                <Pool
                  key={stage}
                  id={id}
                  stage={stage}
                  tasks={tasks}
                  over={over}
                  setOver={setOver}
                  onUpdate={onUpdate}
                  className="min-h-24 rounded-xl border border-line bg-field/50 p-2 transition-colors"
                >
                  <h3 className="mb-2 flex items-center px-1 text-xs font-semibold text-muted">
                    {label}
                    <span className="ml-auto rounded-full bg-hover px-1.5 tabular-nums">
                      {cards.length}
                    </span>
                  </h3>
                  <ul className="space-y-2">{cards.map((t) => card(t, `${id}:${t.id}`))}</ul>
                </Pool>
              )
            })}
          </div>
        </section>
      ))}

      <Pool
        id="canceled"
        stage="canceled"
        tasks={tasks}
        over={over}
        setOver={setOver}
        onUpdate={onUpdate}
        className="mb-4 rounded-xl border border-line bg-field/30 p-2 transition-colors"
      >
        <button
          aria-expanded={closedOpen}
          onClick={() => setClosedOpen((v) => !v)}
          className="flex w-full items-center px-1 text-xs font-semibold text-muted"
        >
          <span
            aria-hidden
            className={`mr-1.5 transition-transform ${closedOpen ? 'rotate-90' : ''}`}
          >
            ▶
          </span>
          Closed (canceled)
          <span className="ml-auto rounded-full bg-hover px-1.5 tabular-nums">{closed.length}</span>
        </button>
        {closedOpen && (
          <ul className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {closed.map((t) => card(t, `closed:${t.id}`))}
          </ul>
        )}
      </Pool>
    </div>
  )
}
