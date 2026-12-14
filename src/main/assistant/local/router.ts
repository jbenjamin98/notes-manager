import type { Db } from '../../db'
import { listUpcoming, localDate } from '../../calendar/sync'

/**
 * Questions that are lookups, not language problems. Answered from the local index, in plain
 * sentences, with no AI and no tokens. Returns null when the question needs a model.
 */
export interface LocalAnswer {
  text: string
  /** What the answer was computed from, for the quiet "Answered on your computer" tag. */
  basis: string
}

export function localRoute(db: Db, question: string, now = new Date()): LocalAnswer | null {
  const q = question
    .trim()
    .toLowerCase()
    .replace(/[?!.]+$/, '')

  if (/\b(next|upcoming)\b.*\b(meeting|call|event)\b|\bwhen('?s| is) my next\b/.test(q)) {
    const today = localDate(now)
    const nowHm = now.toTimeString().slice(0, 5)
    const next = listUpcoming(db, today).find(
      (e) => e.date > today || (e.startTime !== null && e.startTime >= nowHm)
    )
    return {
      text: next
        ? `Your next meeting is "${next.title}" ${next.date === today ? 'today' : 'on ' + next.date}${next.startTime ? ' at ' + next.startTime : ''}.`
        : 'You have no upcoming meetings on your calendar.',
      basis: 'calendar'
    }
  }
  return null
}
