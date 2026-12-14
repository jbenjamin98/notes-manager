import { parseFrontmatter, parseTaskLine, splitLines } from './parse'
import { taskId, ulid } from './ids'

/** All edits are pure string -> string and touch only the lines they target. */

const eolOf = (content: string): string => (content.includes('\r\n') ? '\r\n' : '\n')

/** Flip a task's checkbox, located by its inline ^id. Returns null if not found. */
export function setTaskChecked(content: string, id: string, checked: boolean): string | null {
  const lines = splitLines(content)
  for (let i = 0; i < lines.length; i++) {
    const t = parseTaskLine(lines[i], i)
    if (t?.id === id) {
      const next = lines[i].replace(/^(\s*- \[)( |x|X|-)(\])/, `$1${checked ? 'x' : ' '}$3`)
      if (next === lines[i]) return content
      lines[i] = next
      return lines.join('')
    }
  }
  return null
}

export interface IdentityResult {
  content: string
  noteId: string
  changed: boolean
}

/**
 * Guarantees a frontmatter `id`, and a unique inline ^id on every task line.
 * `isTaken(id)` reports ids owned by OTHER notes (e.g. a task line copy-pasted
 * between notes); those get re-issued here. `forceNewNoteId` handles copied files.
 */
export function ensureIdentity(
  content: string,
  isTaken: (taskId: string) => boolean,
  opts: { forceNewNoteId?: boolean } = {}
): IdentityResult {
  const eol = eolOf(content)
  let lines = splitLines(content)
  let changed = false
  let fm = parseFrontmatter(lines)
  let noteId = typeof fm?.data.id === 'string' ? (fm.data.id as string) : ''

  if (!fm) {
    noteId = ulid()
    lines = [`---${eol}`, `id: "${noteId}"${eol}`, `---${eol}`, ...lines]
    changed = true
  } else if (!noteId || opts.forceNewNoteId) {
    const fresh = ulid()
    const idx = lines.slice(1, fm.endLine).findIndex((l) => /^id\s*:/.test(l))
    if (idx >= 0) lines[idx + 1] = `id: "${fresh}"${eol}`
    else lines.splice(1, 0, `id: "${fresh}"${eol}`)
    noteId = fresh
    changed = true
  }

  fm = parseFrontmatter(lines)
  const start = fm ? fm.endLine + 1 : 0
  const seen = new Set<string>()
  for (let i = start; i < lines.length; i++) {
    const t = parseTaskLine(lines[i], i)
    if (!t) continue
    if (t.id && !seen.has(t.id) && !isTaken(t.id)) {
      seen.add(t.id)
      continue
    }
    let fresh = taskId()
    while (seen.has(fresh) || isTaken(fresh)) fresh = taskId()
    seen.add(fresh)
    const m = /^(.*?)(\r\n|\n|\r)?$/s.exec(lines[i])!
    const body = t.id ? m[1].replace(/\s\^[A-Za-z0-9]{4,12}\s*$/, '') : m[1].replace(/\s+$/, '')
    lines[i] = `${body} ^${fresh}${m[2] ?? ''}`
    changed = true
  }
  return { content: lines.join(''), noteId, changed }
}

/** Set the frontmatter `title`, preserving everything else. Unchanged if there is no frontmatter. */
export function setFrontmatterTitle(content: string, title: string): string {
  const eol = eolOf(content)
  const lines = splitLines(content)
  const fm = parseFrontmatter(lines)
  if (!fm) return content
  const line = `title: ${JSON.stringify(title)}${eol}`
  const idx = lines.slice(1, fm.endLine).findIndex((l) => /^title\s*:/.test(l))
  if (idx >= 0) lines[idx + 1] = line
  else {
    const idLine = lines.slice(1, fm.endLine).findIndex((l) => /^id\s*:/.test(l))
    lines.splice(idLine >= 0 ? idLine + 2 : 1, 0, line)
  }
  return lines.join('')
}

/** Who a short name means in this note: frontmatter `mentions: {"Jacob": "Jacob Anderson"}`. */
export function readMentions(data: Record<string, unknown>): Record<string, string> {
  const m = data.mentions
  if (!m || typeof m !== 'object' || Array.isArray(m)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(m as Record<string, unknown>))
    if (typeof v === 'string' && k.trim() && v.trim()) out[k.trim()] = v.trim()
  return out
}

/**
 * Set (or with `full` null, remove) which person a short name means in this note. Kept in the
 * note's own frontmatter so it travels with the file (Drive) and survives a rebuild of the index.
 */
export function setFrontmatterMention(content: string, short: string, full: string | null): string {
  const eol = eolOf(content)
  const lines = splitLines(content)
  const fm = parseFrontmatter(lines)
  if (!fm) return content
  const map = readMentions(fm.data)
  if (full) map[short] = full
  else delete map[short]
  // Drop the old `mentions:` (inline or a block of indented lines), then write one inline line.
  let start = -1
  let end = -1
  for (let i = 1; i < fm.endLine; i++) {
    if (/^mentions\s*:/.test(lines[i])) {
      start = i
      end = i + 1
      while (end < fm.endLine && /^\s+\S/.test(lines[end])) end++
      break
    }
  }
  const line = Object.keys(map).length ? [`mentions: ${JSON.stringify(map)}${eol}`] : []
  if (start >= 0) lines.splice(start, end - start, ...line)
  else lines.splice(fm.endLine, 0, ...line)
  return lines.join('')
}

/** Set a task's checkbox to open `[ ]`, done `[x]` or canceled `[-]`. Null if the task isn't found. */
export function setTaskBox(
  content: string,
  id: string,
  box: 'open' | 'done' | 'canceled'
): string | null {
  const lines = splitLines(content)
  const ch = box === 'done' ? 'x' : box === 'canceled' ? '-' : ' '
  for (let i = 0; i < lines.length; i++) {
    if (parseTaskLine(lines[i], i)?.id !== id) continue
    lines[i] = lines[i].replace(/^(\s*- \[)( |x|X|-)(\])/, `$1${ch}$3`)
    return lines.join('')
  }
  return null
}

/** Set or clear one task's due date. */
export function setTaskDue(content: string, id: string, due: string | null): string | null {
  return setTaskField(content, id, 'due', due)
}

/**
 * Set (or clear, with null) one `| key:value` field on a task line (due, priority, stage...).
 * Other fields are preserved; spacing around ` | ` is normalised. Null if the task isn't found.
 */
export function setTaskField(
  content: string,
  id: string,
  key: 'due' | 'priority' | 'stage',
  value: string | null
): string | null {
  const lines = splitLines(content)
  const re = new RegExp(`^${key}:`, 'i')
  for (let i = 0; i < lines.length; i++) {
    const t = parseTaskLine(lines[i], i)
    if (t?.id !== id) continue
    const m = /^(.*?)(\r\n|\n|\r)?$/s.exec(lines[i])!
    const body = m[1].replace(/\s\^[A-Za-z0-9]{4,12}\s*$/, '')
    const segs = body.split(/\s+\|\s+/).filter((s) => !re.test(s.trim()))
    if (value) segs.push(`${key}:${value}`)
    lines[i] = `${segs.join(' | ')} ^${id}${m[2] ?? ''}`
    return lines.join('')
  }
  return null
}

/**
 * Remove the `| owner | due | ...` fields from the task lines with these ids (all task lines when
 * `ids` is omitted). The database holds those values; the line keeps the checkbox, the wording
 * (and its source link) and the `^id`. Returns the content unchanged when nothing has fields.
 */
export function stripTaskFields(content: string, ids?: Set<string>): string {
  const lines = splitLines(content)
  let changed = false
  for (let i = 0; i < lines.length; i++) {
    const t = parseTaskLine(lines[i], i)
    if (!t?.id || !t.fields.length || (ids && !ids.has(t.id))) continue
    const m = /^(.*?)(\r\n|\n|\r)?$/s.exec(lines[i])!
    const body = m[1].replace(/\s\^[A-Za-z0-9]{4,12}\s*$/, '')
    const desc = body.split(/\s+\|\s+/)[0]
    lines[i] = `${desc} ^${t.id}${m[2] ?? ''}`
    changed = true
  }
  return changed ? lines.join('') : content
}

/** Replace a task's wording (keeps the checkbox, any fields and the ^id). Null if not found. */
export function setTaskDescription(content: string, id: string, text: string): string | null {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return null
  const lines = splitLines(content)
  for (let i = 0; i < lines.length; i++) {
    if (parseTaskLine(lines[i], i)?.id !== id) continue
    const m = /^(\s*- \[[ xX-]\] )(.*?)(\r\n|\n|\r)?$/s.exec(lines[i])!
    const body = m[2].replace(/\s\^[A-Za-z0-9]{4,12}\s*$/, '')
    const [, ...fields] = body.split(/\s+\|\s+/)
    lines[i] = `${m[1]}${[clean, ...fields].join(' | ')} ^${id}${m[3] ?? ''}`
    return lines.join('')
  }
  return null
}

/** Append a line to the end of the file, making sure the previous content ends with a newline. */
export function appendLine(content: string, line: string): string {
  const eol = eolOf(content)
  const base = content.length === 0 || /(\r\n|\n|\r)$/.test(content) ? content : content + eol
  return base + line + eol
}

/** Set (or, with null, remove) a simple one-line frontmatter field, preserving everything else. */
export function setFrontmatterField(content: string, key: string, value: string | null): string {
  const eol = eolOf(content)
  const lines = splitLines(content)
  const fm = parseFrontmatter(lines)
  if (!fm) return content
  const at = lines
    .slice(1, fm.endLine)
    .findIndex((l) => l.startsWith(`${key}:`) || l.startsWith(`${key} :`))
  if (value === null) {
    if (at >= 0) lines.splice(at + 1, 1)
    return lines.join('')
  }
  const line = `${key}: ${JSON.stringify(value)}${eol}`
  if (at >= 0) lines[at + 1] = line
  else lines.splice(fm.endLine, 0, line)
  return lines.join('')
}
