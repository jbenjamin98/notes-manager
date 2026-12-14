import type { TaskItem } from '@shared/contract'

export type Stage = 'todo' | 'doing' | 'review' | 'blocked' | 'done' | 'canceled'

export const STAGE_LABEL: Record<Stage, string> = {
  todo: 'To do',
  doing: 'In progress',
  review: 'In review',
  blocked: 'Blocked',
  done: 'Done',
  canceled: 'Closed (canceled)'
}

export const stageOf = (t: TaskItem): Stage =>
  t.status === 'completed' ? 'done' : t.status === 'canceled' ? 'canceled' : t.stage
