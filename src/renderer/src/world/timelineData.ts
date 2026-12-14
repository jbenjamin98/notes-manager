import type { NoteSummary, TaskItem } from '@shared/contract'
import type { WorldItem } from './types'

export type EventKind = 'note' | 'meeting' | 'task' | 'done' | 'insight'
export interface TimeEvent {
  id: string
  kind: EventKind
  at: number
  label: string
  /** note path, task id or insight id */
  ref: string
}

export const KIND: Record<EventKind, { color: string; name: string }> = {
  note: { color: '#ffb347', name: 'Notes' },
  meeting: { color: '#6ec6ff', name: 'Meetings' },
  task: { color: '#ffd166', name: 'Tasks started' },
  done: { color: '#5eead4', name: 'Tasks done' },
  insight: { color: '#c792ff', name: 'Insights' }
}
export const KINDS = Object.keys(KIND) as EventKind[]
export const kindInfo = (k: EventKind): { color: string; name: string } => KIND[k]

/** Everything that was created over time, from what the app already knows. */
export function buildEvents(
  notes: NoteSummary[],
  tasks: TaskItem[],
  items: WorldItem[]
): TimeEvent[] {
  const out: TimeEvent[] = []
  const ms = (s: string | null | undefined): number | null => {
    if (!s) return null
    const t = Date.parse(s.length === 10 ? `${s}T12:00:00` : s)
    return Number.isFinite(t) ? t : null
  }
  for (const n of notes) {
    const at = ms(n.date)
    if (at && !n.isConflict)
      out.push({
        id: `n:${n.id}`,
        kind: n.type === 'meeting' ? 'meeting' : 'note',
        at,
        label: n.title,
        ref: n.path
      })
  }
  for (const t of tasks) {
    const a = ms(t.since)
    if (a) out.push({ id: `t:${t.id}`, kind: 'task', at: a, label: t.description, ref: t.id })
    const d = ms(t.completedAt)
    if (d) out.push({ id: `d:${t.id}`, kind: 'done', at: d, label: t.description, ref: t.id })
  }
  for (const i of items) {
    const at = ms(i.at)
    if (at) out.push({ id: `i:${i.id}`, kind: 'insight', at, label: i.text, ref: i.id })
  }
  return out.sort((a, b) => a.at - b.at)
}
