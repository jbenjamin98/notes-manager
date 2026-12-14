import type { InsightItem } from '@shared/contract'

type InsightKind = InsightItem['kind']

/** One insight as the world sees it, whether it is waiting for review or was filed on its own. */
export interface WorldItem {
  id: string
  kind: InsightKind
  text: string
  sourceType: 'meeting' | 'email' | 'chat' | 'note'
  sourceLabel: string
  due: string | null
  owner: string | null
  /** When it was found (ISO date), for the timeline. */
  at: string | null
  /** Overdue, due soon, or asked of you. */
  urgent: boolean
  /** Set for knowledge that was filed without review: still marked Auto, or already looked at. */
  filed?: 'pending' | 'reviewed'
}

export interface WorldActions {
  /** Turn it into a task (or keep it, for knowledge). */
  accept: (id: string) => Promise<void>
  dismiss: (id: string) => Promise<void>
  openSource: (id: string) => Promise<void>
  filedReviewed: (id: string) => Promise<void>
  filedUndo: (id: string) => Promise<void>
  /** The Co-Pilot: ask a question, get the reply text. */
  ask: (text: string) => Promise<string>
  /** Mailbox: file what was typed as a task or a note; resolves to a short confirmation. */
  capture: (text: string, as: 'task' | 'note', due: string | null) => Promise<string>
}

export type Quality = 'high' | 'low'
export type SceneId = 'island' | 'library' | 'timeline'
