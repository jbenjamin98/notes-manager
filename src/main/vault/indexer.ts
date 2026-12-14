import type { Db } from '../db'
import { parseNote } from './parse'
import { readMentions } from './edit'
import { sha256 } from './ids'
import { extractEntities } from '../entities/extract'
import { inferDue, type PersonIndex } from '../entities/infer'
import type { Matcher } from '../entities/registry'
import { addEvent, type TaskFieldsSnap } from './taskstore'
import { pruneOrphans, replaceNoteEntities } from '../entities/store'

export interface IndexInput {
  relPath: string
  content: string
  mtimeMs: number
  size: number
  meAliases: string[]
  matcher: Matcher
  /** Known people, for inferring who a task is for from its wording. */
  people: PersonIndex
  /** Saved fields by task id, for tasks seen for the first time (a rebuilt index). */
  restore?: Record<string, TaskFieldsSnap>
}

const DATE_RE = /^(\d{4}-\d{2}-\d{2})/

function noteType(relPath: string, fm: Record<string, unknown>): 'meeting' | 'adhoc' | 'inbox' {
  if (relPath.startsWith('inbox/')) return 'inbox'
  return fm.type === 'meeting' ? 'meeting' : 'adhoc'
}

function noteDate(relPath: string, fm: Record<string, unknown>, mtimeMs: number): string {
  const fromFm =
    fm.date instanceof Date ? fm.date.toISOString().slice(0, 10) : String(fm.date ?? '')
  if (DATE_RE.test(fromFm)) return fromFm.slice(0, 10)
  const file = relPath.split('/').pop() ?? ''
  const m = DATE_RE.exec(file)
  return m ? m[1] : new Date(mtimeMs).toISOString().slice(0, 10)
}

/** Owner of a task id (other than `noteId`), if any. Used to detect copy-pasted task lines. */
export function taskOwnerElsewhere(db: Db, id: string, noteId: string): boolean {
  const r = db.prepare('SELECT note_id FROM tasks WHERE id = ?').get(id) as
    { note_id: string } | undefined
  return !!r && r.note_id !== noteId
}

/** Path of another note already using this note id, if any. */
export function noteIdPath(db: Db, noteId: string): string | null {
  const r = db.prepare('SELECT file_path FROM notes WHERE id = ?').get(noteId) as
    { file_path: string } | undefined
  return r?.file_path ?? null
}

/**
 * Replace everything derived from one file, atomically. Content must already
 * carry identity (frontmatter id + task ids) — see ensureIdentity.
 */
export function indexNote(
  db: Db,
  input: IndexInput
): { noteId: string; tasks: number; strip: string[] } {
  const { relPath, content, mtimeMs, size, meAliases } = input
  const parsed = parseNote(content)
  const fm = parsed.frontmatter?.data ?? {}
  const noteId = String(fm.id ?? '')
  if (!noteId) throw new Error(`indexNote: ${relPath} has no frontmatter id`)

  const title =
    (typeof fm.title === 'string' && fm.title.trim()) ||
    parsed.title ||
    (relPath.split('/').pop() ?? relPath).replace(/\.md$/i, '')
  const account = typeof fm.account === 'string' ? fm.account : null
  const eventId = typeof fm.calendar_event_id === 'string' ? fm.calendar_event_id : null
  const mine = new Set(['me', ...meAliases.map((a) => a.toLowerCase())])

  const keep = new Set<string>()
  const strip: string[] = []
  const noteDateIso = noteDate(relPath, fm, mtimeMs)
  db.exec('BEGIN')
  try {
    // A moved/renamed file keeps its id; free up the path if another row holds it.
    db.prepare('DELETE FROM notes WHERE file_path = ? AND id <> ?').run(relPath, noteId)
    db.prepare(
      `INSERT INTO notes (id,file_path,title,type,date,account,calendar_event_id,llm_blocked,body_text,series,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(id) DO UPDATE SET file_path=excluded.file_path,title=excluded.title,type=excluded.type,
         date=excluded.date,account=excluded.account,calendar_event_id=excluded.calendar_event_id,
         llm_blocked=excluded.llm_blocked,body_text=excluded.body_text,series=excluded.series,updated_at=CURRENT_TIMESTAMP`
    ).run(
      noteId,
      relPath,
      title,
      noteType(relPath, fm),
      noteDateIso,
      account,
      eventId,
      0,
      parsed.body,
      typeof fm.series === 'string' && fm.series.trim() ? fm.series.trim() : null
    )

    // Tasks: upsert by inline id, keep assigned_at, track completion transitions, drop removed.
    const existing = new Map(
      (
        db.prepare('SELECT id,status,completed_at FROM tasks WHERE note_id = ?').all(noteId) as {
          id: string
          status: string
          completed_at: string | null
        }[]
      ).map((r) => [r.id, r])
    )
    type Row = {
      owner: string
      due_date: string | null
      priority: string | null
      est_minutes: number | null
      stage: string
      auto_due: number
      status: string
      people: string
    }
    const getRow = db.prepare(
      'SELECT owner,due_date,priority,est_minutes,stage,auto_due,status,people FROM tasks WHERE id = ?'
    )
    const upsert = db.prepare(
      `INSERT INTO tasks (id,note_id,line_hash,description,owner,is_mine,due_date,priority,est_minutes,status,completed_at,auto_owner,auto_due,source_id,source_label,stage,people)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET line_hash=excluded.line_hash,description=excluded.description,
         owner=excluded.owner,is_mine=excluded.is_mine,due_date=excluded.due_date,priority=excluded.priority,
         est_minutes=excluded.est_minutes,status=excluded.status,completed_at=excluded.completed_at,
         auto_owner=excluded.auto_owner,auto_due=excluded.auto_due,
         source_id=excluded.source_id,source_label=excluded.source_label,stage=excluded.stage,people=excluded.people`
    )
    const firstSeenDone = new Date(
      Math.min(Date.now(), new Date(`${noteDateIso}T12:00:00`).getTime())
    ).toISOString()
    for (const t of parsed.tasks) {
      if (!t.id) continue
      keep.add(t.id)
      const prev = existing.get(t.id)
      const closed = t.checked || t.canceled
      const status = t.canceled ? 'canceled' : t.checked ? 'completed' : 'open'
      // Ticked while the app was watching: now. Already ticked the first time we see it (old notes, a new
      // install): the note's own date (file times are unreliable: we rewrite files to add task ids),
      // so history does not all look like "this week".
      const completedAt = closed
        ? (prev?.completed_at ?? (prev ? new Date().toISOString() : firstSeenDone))
        : null

      // The table owns owner/due/priority/estimate/column. A line that still carries `| fields`
      // (typed by hand, added by quick-add, or from before tasks had a table) is imported once and
      // then stripped from the note. A task we have no row for is restored from the snapshot.
      const row = getRow.get(t.id) as Row | undefined
      const snap = row ? undefined : input.restore?.[t.id]
      const base: Row | TaskFieldsSnap | undefined = row ?? snap
      const has = (f: string): boolean => t.fields.includes(f)
      // Tasks are always yours. A `| @Sarah` field means the task is related to Sarah.
      const owner = 'Me'
      const people = new Set<string>(
        row ? (JSON.parse(row.people || '[]') as string[]) : (snap?.people ?? [])
      )
      if (has('owner') && !mine.has(t.owner.toLowerCase())) people.add(t.owner)
      let due: string | null = has('due')
        ? t.due
        : base
          ? 'due_date' in base
            ? base.due_date
            : base.due
          : t.due
      const priority = has('priority') ? t.priority : base ? base.priority : t.priority
      const est = has('est')
        ? t.estMinutes
        : base
          ? 'est_minutes' in base
            ? base.est_minutes
            : base.est
          : t.estMinutes
      let stage = has('stage') ? t.stage : (base?.stage ?? t.stage)
      if (closed) stage = 'todo'
      else if (row && row.status !== 'open' && !has('stage')) stage = 'todo' // reopened by ticking the box
      let autoDue = base ? ('auto_due' in base ? row!.auto_due : snap!.autoDue ? 1 : 0) : 0
      if (has('due')) autoDue = 0
      // Plain wording is enough for the date on a brand new task: "... by Tuesday" needs no due:.
      // It is worked out once; later edits to the date are the user's.
      if (!base && !t.dueExplicit) {
        const ref = relPath.startsWith('inbox/') ? new Date() : new Date(`${noteDateIso}T12:00:00`)
        const d = inferDue(t.description, ref)
        if (d) {
          due = d
          autoDue = 1
        }
      }
      upsert.run(
        t.id,
        noteId,
        sha256(`${t.description}|${owner}|${due}|${priority}|${stage}`),
        t.description,
        owner,
        1,
        due,
        priority,
        est,
        status,
        completedAt,
        0,
        autoDue,
        t.sourceId,
        t.sourceLabel,
        stage,
        JSON.stringify([...people])
      )
      if (!row) addEvent(db, t.id, 'created', relPath)
      else if (row.status !== status) addEvent(db, t.id, 'status', `${row.status} → ${status}`)
      if (t.fields.length) strip.push(t.id)
    }
    for (const id of existing.keys()) {
      if (!keep.has(id)) db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
    }

    const attendees = Array.isArray(fm.attendees) ? fm.attendees.map(String) : []
    replaceNoteEntities(
      db,
      noteId,
      extractEntities(
        { title, body: applyMentions(parsed.body, readMentions(fm)), attendees, account },
        input.matcher
      )
    )

    db.prepare('DELETE FROM note_chunks WHERE note_id = ?').run(noteId)
    const ins = db.prepare('INSERT INTO note_chunks (note_id,heading,text) VALUES (?,?,?)')
    for (const c of parsed.chunks) ins.run(noteId, c.heading, c.text)

    db.prepare(
      `INSERT INTO file_state (path,hash,mtime_ms,size,indexed_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(path) DO UPDATE SET hash=excluded.hash,mtime_ms=excluded.mtime_ms,size=excluded.size,indexed_at=CURRENT_TIMESTAMP`
    ).run(relPath, sha256(content), mtimeMs, size)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return { noteId, tasks: keep.size, strip }
}

export function removeFromIndex(db: Db, relPath: string): void {
  db.prepare('DELETE FROM notes WHERE file_path = ?').run(relPath)
  db.prepare('DELETE FROM file_state WHERE path = ?').run(relPath)
  pruneOrphans(db)
}

const escRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A note can say who a short name means (`mentions: {"Jacob": "Jacob Anderson"}`, set from Review
 * People). For finding people only, the bare short name is read as the full name; the note's text
 * is never changed. A short name already followed by a capitalised surname is left alone.
 */
export function applyMentions(body: string, mentions: Record<string, string>): string {
  let out = body
  for (const [short, full] of Object.entries(mentions))
    out = out.replace(
      new RegExp(`(?<![\\p{L}\\p{N}_])${escRe(short)}(?![\\p{L}\\p{N}_]|\\s+\\p{Lu})`, 'gu'),
      full
    )
  return out
}
