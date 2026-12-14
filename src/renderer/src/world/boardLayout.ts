import type { TaskItem } from '@shared/contract'

/** Where a card can sit on the board. Blocked is the shelf on top, Closed is the tray below. */
export type Zone = 'todo' | 'doing' | 'review' | 'done' | 'blocked' | 'closed'
export type Stage = 'todo' | 'doing' | 'review' | 'blocked' | 'done' | 'canceled'

export const COLUMNS: { zone: Zone; label: string }[] = [
  { zone: 'todo', label: 'To do' },
  { zone: 'doing', label: 'In progress' },
  { zone: 'review', label: 'In review' },
  { zone: 'done', label: 'Done' }
]

/** Board geometry in board units (the panel is centred on 0,0). */
export const BOARD = {
  w: 9.4,
  h: 6.7,
  card: { w: 2.02, h: 0.8 },
  colW: 2.14,
  colGap: 0.12,
  /** Top of the first card in a column. */
  colTop: 0.83,
  rowStep: 0.9,
  perColumn: 4,
  shelfY: 2.34,
  shelfMax: 4,
  /** Below this y a dropped card goes to the Closed tray; above shelfLine, to Blocked. */
  trayLine: -2.42,
  shelfLine: 1.86,
  doneDays: 14
}

export const columnX = (i: number): number => {
  const total = 4 * BOARD.colW + 3 * BOARD.colGap
  return -total / 2 + BOARD.colW / 2 + i * (BOARD.colW + BOARD.colGap)
}

export interface Placed {
  id: string
  zone: Zone
  x: number
  y: number
}
export interface Overflow {
  zone: Zone
  count: number
  x: number
  y: number
}

const PRI: Record<string, number> = { High: 0, Medium: 1, Low: 2 }
const byPriorityThenDue = (a: TaskItem, b: TaskItem): number =>
  (PRI[a.priority ?? ''] ?? 3) - (PRI[b.priority ?? ''] ?? 3) ||
  (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
  a.description.localeCompare(b.description)

export const zoneOfTask = (t: TaskItem): Zone =>
  t.status === 'completed'
    ? 'done'
    : t.status === 'canceled'
      ? 'closed'
      : t.stage === 'blocked'
        ? 'blocked'
        : t.stage

/** Which stage dropping at a board point means (null: outside every drop area). */
export function stageAt(x: number, y: number): Stage | null {
  if (y > BOARD.shelfLine) return 'blocked'
  if (y < BOARD.trayLine) return 'canceled'
  const total = 4 * BOARD.colW + 3 * BOARD.colGap
  if (Math.abs(x) > total / 2) return null
  const i = Math.min(3, Math.max(0, Math.floor((x + total / 2) / (BOARD.colW + BOARD.colGap))))
  return (['todo', 'doing', 'review', 'done'] as const)[i]
}

/** Put the tasks on the board: columns sorted by priority, a few on the shelf, the rest counted. */
export function placeCards(
  tasks: TaskItem[],
  now: Date = new Date()
): { cards: Placed[]; overflow: Overflow[]; closed: number } {
  const cards: Placed[] = []
  const overflow: Overflow[] = []
  const cutoff = new Date(now.getTime() - BOARD.doneDays * 86_400_000).toISOString().slice(0, 10)
  const by = new Map<Zone, TaskItem[]>()
  for (const t of tasks) {
    const z = zoneOfTask(t)
    if (z === 'done' && (t.completedAt ?? '') < cutoff) continue // old finished work is off the board
    by.set(z, [...(by.get(z) ?? []), t])
  }
  COLUMNS.forEach((c, i) => {
    const list = (by.get(c.zone) ?? []).sort(
      c.zone === 'done'
        ? (a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')
        : byPriorityThenDue
    )
    const room = list.length > BOARD.perColumn ? BOARD.perColumn - 1 : list.length
    list
      .slice(0, room)
      .forEach((t, r) =>
        cards.push({ id: t.id, zone: c.zone, x: columnX(i), y: BOARD.colTop - r * BOARD.rowStep })
      )
    if (list.length > room)
      overflow.push({
        zone: c.zone,
        count: list.length - room,
        x: columnX(i),
        y: BOARD.colTop - room * BOARD.rowStep
      })
  })
  const shelf = (by.get('blocked') ?? []).sort(byPriorityThenDue)
  const sRoom = shelf.length > BOARD.shelfMax ? BOARD.shelfMax - 1 : shelf.length
  const sx = (i: number): number => (i - (BOARD.shelfMax - 1) / 2) * (BOARD.card.w + 0.18)
  shelf
    .slice(0, sRoom)
    .forEach((t, i) => cards.push({ id: t.id, zone: 'blocked', x: sx(i), y: BOARD.shelfY }))
  if (shelf.length > sRoom)
    overflow.push({ zone: 'blocked', count: shelf.length - sRoom, x: sx(sRoom), y: BOARD.shelfY })
  return { cards, overflow, closed: (by.get('closed') ?? []).length }
}
