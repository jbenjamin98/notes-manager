import type { Db } from '../db'

/**
 * Task fields, comments and history. The database is the source of truth for a task's owner,
 * due date, priority, estimate and column; the note line only carries the checkbox, the wording
 * and the `^id`. A JSON snapshot in the vault (system/tasks.json) lets a rebuilt index get all of
 * it back.
 */

export interface TaskComment {
  id: number
  ts: string
  body: string
}

export interface TaskEvent {
  id: number
  ts: string
  kind: string
  detail: string
}

export interface TaskFieldsSnap {
  owner: string
  due: string | null
  priority: string | null
  est: number | null
  stage: string
  autoDue: boolean
  people?: string[]
}

export interface TaskSnapshot {
  version: 1
  tasks: Record<string, TaskFieldsSnap>
  comments: { taskId: string; ts: string; body: string }[]
  events: { taskId: string; ts: string; kind: string; detail: string }[]
}

const now = (): string => new Date().toISOString()

export function addEvent(db: Db, taskId: string, kind: string, detail = ''): void {
  db.prepare('INSERT INTO task_events (task_id,ts,kind,detail) VALUES (?,?,?,?)').run(
    taskId,
    now(),
    kind,
    detail
  )
}

export function addComment(db: Db, taskId: string, body: string): TaskComment {
  const text = body.trim()
  if (!text) throw new Error('Write a comment first.')
  const ts = now()
  const r = db
    .prepare('INSERT INTO task_comments (task_id,ts,body) VALUES (?,?,?)')
    .run(taskId, ts, text)
  return { id: Number(r.lastInsertRowid), ts, body: text }
}

export function deleteComment(db: Db, commentId: number): boolean {
  return db.prepare('DELETE FROM task_comments WHERE id = ?').run(commentId).changes > 0
}

export function commentsFor(db: Db, taskId: string): TaskComment[] {
  return db
    .prepare('SELECT id, ts, body FROM task_comments WHERE task_id = ? ORDER BY ts, id')
    .all(taskId) as unknown as TaskComment[]
}

export function eventsFor(db: Db, taskId: string): TaskEvent[] {
  return db
    .prepare('SELECT id, ts, kind, detail FROM task_events WHERE task_id = ? ORDER BY ts, id')
    .all(taskId) as unknown as TaskEvent[]
}

export function commentCounts(db: Db): Map<string, number> {
  const rows = db
    .prepare('SELECT task_id AS id, COUNT(*) AS n FROM task_comments GROUP BY task_id')
    .all() as unknown as { id: string; n: number }[]
  return new Map(rows.map((r) => [r.id, r.n]))
}

export function exportSnapshot(db: Db): TaskSnapshot {
  const rows = db
    .prepare(
      'SELECT id, owner, due_date, priority, est_minutes, stage, auto_due, people FROM tasks'
    )
    .all() as unknown as {
    id: string
    owner: string
    due_date: string | null
    priority: string | null
    est_minutes: number | null
    stage: string
    auto_due: number
    people: string
  }[]
  const tasks: Record<string, TaskFieldsSnap> = {}
  for (const r of rows)
    tasks[r.id] = {
      owner: r.owner,
      due: r.due_date,
      priority: r.priority,
      est: r.est_minutes,
      stage: r.stage,
      autoDue: !!r.auto_due,
      people: JSON.parse(r.people || '[]') as string[]
    }
  const comments = db
    .prepare('SELECT task_id AS taskId, ts, body FROM task_comments ORDER BY id')
    .all() as unknown as TaskSnapshot['comments']
  const events = db
    .prepare('SELECT task_id AS taskId, ts, kind, detail FROM task_events ORDER BY id')
    .all() as unknown as TaskSnapshot['events']
  return { version: 1, tasks, comments, events }
}

export function parseSnapshot(text: string): TaskSnapshot | null {
  try {
    const s = JSON.parse(text) as Partial<TaskSnapshot>
    if (!s || s.version !== 1 || typeof s.tasks !== 'object') return null
    return {
      version: 1,
      tasks: s.tasks ?? {},
      comments: Array.isArray(s.comments) ? s.comments : [],
      events: Array.isArray(s.events) ? s.events : []
    }
  } catch {
    return null
  }
}

/** Put a snapshot's comments and history back into an empty log (a rebuilt index). */
export function restoreLog(db: Db, snap: TaskSnapshot): void {
  const n = db.prepare('SELECT COUNT(*) AS n FROM task_comments').get() as { n: number }
  const e = db.prepare('SELECT COUNT(*) AS n FROM task_events').get() as { n: number }
  if (n.n || e.n) return
  const c = db.prepare('INSERT INTO task_comments (task_id,ts,body) VALUES (?,?,?)')
  const v = db.prepare('INSERT INTO task_events (task_id,ts,kind,detail) VALUES (?,?,?,?)')
  db.exec('BEGIN')
  try {
    for (const x of snap.comments) c.run(x.taskId, x.ts, x.body)
    for (const x of snap.events) v.run(x.taskId, x.ts, x.kind, x.detail)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/** Drop history for tasks that are gone and have no comments (keeps the log from growing forever). */
export function pruneLog(db: Db): void {
  db.prepare(
    `DELETE FROM task_events WHERE task_id NOT IN (SELECT id FROM tasks)
       AND task_id NOT IN (SELECT task_id FROM task_comments)`
  ).run()
}
