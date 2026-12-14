import type { Db } from '../db'
import type { Vault } from '../vault/vault'
import { openEventNote } from '../calendar/openEvent'
import { getInsight, setStatus, type InsightRow } from './store'
import { addWaiting, ownerIsMe } from '../waiting/waiting'

/** Link text a person can read, pointing back to where an insight came from. */
export const sourceLink = (i: Pick<InsightRow, 'id' | 'sourceLabel'>): string =>
  `[${i.sourceLabel}](nm://src/${i.id})`

const HEADING: Record<string, string> = {
  decision: 'Decisions',
  change: 'Changes',
  risk: 'Risks and blockers',
  question: 'Open questions',
  fact: 'Who is who'
}

const kv = (db: Db, k: string): string | null =>
  (db.prepare('SELECT value FROM kv WHERE key = ?').get(k) as { value: string } | undefined)
    ?.value ?? null
const kvSet = (db: Db, k: string, v: string): void => {
  db.prepare(
    'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(k, v)
}

/** Put a line under a heading in a note, creating the heading when it is missing. */
export function addUnderHeading(content: string, heading: string, line: string): string {
  const h = `## ${heading}`
  const lines = content.replace(/\s+$/, '').split('\n')
  const at = lines.findIndex((l) => l.trim() === h)
  if (at < 0) return `${lines.join('\n')}\n\n${h}\n${line}\n`
  let end = at + 1
  while (end < lines.length && !/^#{1,6}\s/.test(lines[end])) end++
  // Insert after the last non-blank line of the section.
  let ins = end
  while (ins > at + 1 && !lines[ins - 1].trim()) ins--
  lines.splice(ins, 0, line)
  return lines.join('\n') + '\n'
}

export interface AcceptResult {
  kind: 'task' | 'note' | 'waiting'
  path: string
}

/**
 * Accepting turns an insight into something durable: a task (for things to do) or a line in the
 * meeting's note or the month's Insights log (for decisions, risks, questions and facts). Either
 * way it carries a readable link back to the source.
 */
export async function acceptInsight(
  db: Db,
  vault: Vault,
  id: string,
  now: Date,
  edits: { text?: string; owner?: string | null; due?: string | null } = {},
  me: string[] = [],
  auto = false
): Promise<AcceptResult> {
  const i = getInsight(db, id)
  if (!i) throw new Error('That item is no longer there.')
  const text = (edits.text ?? i.text).trim()
  const owner = edits.owner === undefined ? i.owner : edits.owner
  const due = edits.due === undefined ? i.due : edits.due
  let res: AcceptResult
  const todo = i.kind === 'action' || i.kind === 'ask' || i.kind === 'promise'
  if (todo && !ownerIsMe(owner, me)) {
    // Only your own work is a task; someone else's action is kept as a Waiting On note line.
    const r = await addWaiting(db, vault, { who: owner!, text, due, link: sourceLink(i) }, now, {
      notePath: i.sourceRef.notePath ?? null,
      eventId: i.sourceRef.eventId ?? null
    })
    res = { kind: 'waiting', path: r.path }
  } else if (todo) {
    const r = await vault.appendInboxTask(
      {
        description: `${text} ${sourceLink(i)}`,
        owner: owner || 'Me',
        due,
        priority: null,
        estMinutes: null,
        ownerExplicit: true
      },
      now
    )
    res = { kind: 'task', path: r.path }
  } else {
    const label = {
      decision: 'Decision',
      change: 'Change',
      risk: 'Risk',
      question: 'Question',
      fact: 'Fact'
    }[i.kind]
    // Lines filed without review carry a highlighted mark; clearing it means "reviewed".
    const line = `- ${auto ? `${AUTO_MARK} ` : ''}**${label}:** ${text}${owner ? ` (${owner})` : ''} ${sourceLink(i)}`
    let path = i.sourceRef.notePath ?? null
    if (!path && i.sourceRef.eventId) path = await openEventNote(db, vault, i.sourceRef.eventId)
    if (!path) {
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      path = kv(db, `insights.log.${ym}`)
      if (!path) {
        path = await vault.createNote({ kind: 'adhoc', title: `Insights ${ym}`, date: `${ym}-01` })
        kvSet(db, `insights.log.${ym}`, path)
      }
    }
    const { content, hash } = await vault.readNote(path)
    await vault.saveNote(path, addUnderHeading(content, HEADING[i.kind] ?? 'Insights', line), hash)
    res = { kind: 'note', path }
    if (auto)
      db.prepare(
        "UPDATE insights SET auto = 1, filed_path = ?, filed_line = ?, filed_at = datetime('now') WHERE id = ?"
      ).run(path, line, id)
  }
  setStatus(db, id, 'accepted')
  return res
}

/** What email and chat insights are filed without a review: lasting knowledge, not things to do. */
export const AUTO_KINDS = ['decision', 'change', 'risk', 'question', 'fact']
export const AUTO_MIN_CONFIDENCE = 0.6
export const AUTO_MARK = '==Auto=='

/** File new knowledge from email and chat straight into notes, marked so it can be reviewed later. */
export async function autoFileInsights(
  db: Db,
  vault: Vault,
  now: Date,
  me: string[] = []
): Promise<number> {
  const rows = db
    .prepare(
      `SELECT id FROM insights WHERE status = 'new' AND source_type IN ('email','chat')
          AND kind IN (${AUTO_KINDS.map(() => '?').join(',')}) AND confidence >= ?
        ORDER BY coalesce(source_at, created_at) LIMIT 40`
    )
    .all(...AUTO_KINDS, AUTO_MIN_CONFIDENCE) as { id: string }[]
  let n = 0
  for (const r of rows) {
    try {
      await acceptInsight(db, vault, r.id, now, {}, me, true)
      n++
    } catch {
      /* a note that cannot be written to now is tried again on the next run */
    }
  }
  return n
}

export interface FiledItem {
  id: string
  kind: string
  text: string
  sourceLabel: string
  filedAt: string
  path: string
  /** pending: still marked Auto; reviewed: the mark was cleared. */
  state: 'pending' | 'reviewed'
}

const lineWithId = (content: string, id: string): { lines: string[]; at: number } => {
  const lines = content.split('\n')
  return { lines, at: lines.findIndex((l) => l.includes(`(nm://src/${id})`)) }
}

/** What was filed on its own in the last weeks, and whether you have looked at it. */
export async function listFiled(db: Db, vault: Vault, days = 21): Promise<FiledItem[]> {
  const rows = db
    .prepare(
      `SELECT id, kind, text, source_label AS sourceLabel, filed_at AS filedAt, filed_path AS path
         FROM insights WHERE auto = 1 AND status = 'accepted' AND filed_path IS NOT NULL
          AND filed_at > datetime('now', ?) ORDER BY filed_at DESC LIMIT 100`
    )
    .all(`-${days} days`) as unknown as Omit<FiledItem, 'state'>[]
  const cache = new Map<string, string | null>()
  const out: FiledItem[] = []
  for (const r of rows) {
    if (!cache.has(r.path))
      cache.set(
        r.path,
        await vault.readNote(r.path).then(
          (n) => n.content,
          () => null
        )
      )
    const content = cache.get(r.path)
    if (content == null) continue
    const { lines, at } = lineWithId(content, r.id)
    if (at < 0) continue // deleted by hand: nothing left to review
    out.push({ ...r, state: lines[at].includes(AUTO_MARK) ? 'pending' : 'reviewed' })
  }
  return out
}

async function editFiled(
  db: Db,
  vault: Vault,
  id: string,
  edit: (line: string) => string | null
): Promise<void> {
  const row = db.prepare('SELECT filed_path AS p FROM insights WHERE id = ?').get(id) as
    { p: string | null } | undefined
  if (!row?.p) return
  const { content, hash } = await vault.readNote(row.p)
  const { lines, at } = lineWithId(content, id)
  if (at < 0) return
  const next = edit(lines[at])
  if (next === null) lines.splice(at, 1)
  else lines[at] = next
  await vault.saveNote(row.p, lines.join('\n'), hash)
}

/** "Looks right": clear the Auto mark and keep the line. */
export const markFiledReviewed = (db: Db, vault: Vault, id: string): Promise<void> =>
  editFiled(db, vault, id, (l) => l.replace(`${AUTO_MARK} `, ''))

/** Take the line back out of the note and keep it from coming back. */
export async function unfile(db: Db, vault: Vault, id: string): Promise<void> {
  await editFiled(db, vault, id, () => null)
  setStatus(db, id, 'dismissed')
}

/** Where to go to see the original: a note to open, or an external page. */
export async function sourceTarget(
  db: Db,
  vault: Vault | null,
  id: string
): Promise<{
  path: string | null
  url: string | null
  thread: { id: string; subject: string } | null
}> {
  const i = getInsight(db, id)
  const none = { path: null, url: null, thread: null }
  if (!i) return none
  const r = i.sourceRef
  if (i.sourceType === 'meeting' || i.sourceType === 'note') {
    if (r.notePath) return { ...none, path: r.notePath }
    if (r.eventId && vault) return { ...none, path: await openEventNote(db, vault, r.eventId) }
    if (r.fileId) return { ...none, url: `https://docs.google.com/document/d/${r.fileId}` }
  }
  if (i.sourceType === 'email' && r.threadId)
    return { ...none, thread: { id: r.threadId, subject: i.sourceLabel.split(' · ')[1] ?? '' } }
  if (i.sourceType === 'chat') return { ...none, url: 'https://chat.google.com/' }
  return none
}
