import { z } from 'zod'
import type { Db } from '../db'
import type { JsonGenerator } from '../assistant/assistant'

/**
 * Relationships between the things in your notes: people, customers, projects, systems.
 *
 * Who is *linked* to whom is computed (never stored) from what already exists: two entities in the
 * same note, or named by the same insight. What the link *means* ("Priya reports to Sam", "Acme is
 * a customer of ours") is proposed by the AI from the sentences where both appear, and kept only
 * as a proposal until the owner confirms, corrects or rejects it. Confirmed and rejected pairs steer
 * the next proposals; a rejected pair is never proposed again.
 */
export const KINDS = [
  'works_with',
  'reports_to',
  'manages',
  'owns',
  'customer_of',
  'sponsors',
  'blocked_by',
  'depends_on',
  'part_of',
  'related'
] as const
export type RelationKind = (typeof KINDS)[number] | string
export type Dir = 'ab' | 'ba' | 'both'
export type Status = 'proposed' | 'confirmed' | 'rejected'

export const KIND_LABEL: Record<string, string> = {
  works_with: 'works with',
  reports_to: 'reports to',
  manages: 'manages',
  owns: 'owns',
  customer_of: 'is a customer of',
  sponsors: 'sponsors',
  blocked_by: 'is blocked by',
  depends_on: 'depends on',
  part_of: 'is part of',
  related: 'is related to'
}

export interface Link {
  a: string
  b: string
  /** How many notes and insights mention both. */
  support: number
  /** ISO dates of those notes and insights (newest first, capped). */
  dates: string[]
}
export interface Relation {
  a: string
  b: string
  kind: string
  label: string
  dir: Dir
  status: Status
  confidence: number
  evidence: string
}
export interface GraphNode {
  id: string
  name: string
  category: string
  notes: number
  lastSeen: string | null
}
export interface GraphEdge extends Link {
  relation: Relation | null
}
export interface RelationGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** Earliest and latest date among the edges, for the time slider. */
  from: string | null
  to: string | null
  proposed: number
}

const NOT_CONFLICT = `n.file_path NOT LIKE '% (%).md' AND lower(n.file_path) NOT LIKE '%conflict%'`
const pairKey = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x])

/** Every pair of entities that appear together, with when. Notes the owner blocked from AI still count here (nothing leaves the computer). */
export function computeLinks(db: Db, maxNodes = 60): { links: Link[]; nodes: GraphNode[] } {
  const stats = db
    .prepare(
      `SELECT e.id, e.name, e.category, count(DISTINCT ne.note_id) AS notes, max(n.date) AS last
         FROM entities e JOIN note_entities ne ON ne.entity_id = e.id
         JOIN notes n ON n.id = ne.note_id AND ${NOT_CONFLICT}
        GROUP BY e.id ORDER BY notes DESC, e.name LIMIT ?`
    )
    .all(maxNodes) as unknown as {
    id: string
    name: string
    category: string
    notes: number
    last: string | null
  }[]
  const keep = new Set(stats.map((s) => s.id))
  const byName = new Map(stats.map((s) => [s.name.toLowerCase(), s.id]))
  const pairs = new Map<string, Link>()
  const add = (x: string, y: string, date: string): void => {
    if (x === y || !keep.has(x) || !keep.has(y)) return
    const [a, b] = pairKey(x, y)
    const k = `${a}|${b}`
    const cur = pairs.get(k) ?? { a, b, support: 0, dates: [] }
    cur.support++
    cur.dates.push(date)
    pairs.set(k, cur)
  }
  // Two entities in the same note.
  const inNote = db
    .prepare(
      `SELECT a.entity_id AS x, b.entity_id AS y, n.date AS date
         FROM note_entities a JOIN note_entities b ON a.note_id = b.note_id AND a.entity_id < b.entity_id
         JOIN notes n ON n.id = a.note_id AND ${NOT_CONFLICT}`
    )
    .all() as unknown as { x: string; y: string; date: string }[]
  for (const r of inNote) add(r.x, r.y, r.date)
  // Two entities named by the same insight (a decision, a risk, a request).
  const inInsight = db
    .prepare(
      `SELECT a.entity_name AS x, b.entity_name AS y, substr(coalesce(i.source_at, i.created_at), 1, 10) AS date
         FROM insight_entities a JOIN insight_entities b ON a.insight_id = b.insight_id AND a.entity_name < b.entity_name
         JOIN insights i ON i.id = a.insight_id AND i.status <> 'dismissed'`
    )
    .all() as unknown as { x: string; y: string; date: string }[]
  for (const r of inInsight) {
    const x = byName.get(r.x.toLowerCase())
    const y = byName.get(r.y.toLowerCase())
    if (x && y) add(x, y, r.date)
  }
  const links = [...pairs.values()]
    .map((l) => ({ ...l, dates: l.dates.sort().reverse().slice(0, 60) }))
    .sort((p, q) => q.support - p.support)
  return {
    links,
    nodes: stats.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      notes: s.notes,
      lastSeen: s.last
    }))
  }
}

export function listRelations(db: Db): Relation[] {
  return db
    .prepare('SELECT a, b, kind, label, dir, status, confidence, evidence FROM entity_relations')
    .all() as unknown as Relation[]
}

/** The constellation: stars (entities), lines (links) and what each line means, if known. */
export function relationGraph(db: Db, minSupport = 2): RelationGraph {
  const { links, nodes } = computeLinks(db)
  const rel = new Map(listRelations(db).map((r) => [`${r.a}|${r.b}`, r]))
  const edges: GraphEdge[] = links
    .map((l) => ({ ...l, relation: rel.get(`${l.a}|${l.b}`) ?? null }))
    // A single co-mention is noise unless you said what it is; a rejected pair is not drawn.
    .filter((e) => e.relation?.status !== 'rejected' && (e.support >= minSupport || e.relation))
  const used = new Set(edges.flatMap((e) => [e.a, e.b]))
  const dates = edges.flatMap((e) => e.dates).sort()
  return {
    nodes: nodes.filter((n) => used.has(n.id)),
    edges,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    proposed: edges.filter((e) => e.relation?.status === 'proposed').length
  }
}

const sentenceWith = (text: string, names: string[]): string | null => {
  const sents = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+|\n+/)
  const low = names.map((n) => n.toLowerCase())
  for (let i = 0; i < sents.length; i++) {
    const win = [sents[i], sents[i + 1] ?? ''].join(' ').toLowerCase()
    if (low.every((n) => win.includes(n)))
      return (sents[i] + ' ' + (sents[i + 1] ?? '')).trim().slice(0, 260)
  }
  return null
}

export interface Candidate {
  a: GraphNode
  b: GraphNode
  support: number
  snippets: string[]
}

/** Strongest linked pairs that have not been typed yet (or grew a lot since), with their sentences. */
export function candidates(db: Db, max = 24): Candidate[] {
  const { links, nodes } = computeLinks(db)
  const node = new Map(nodes.map((n) => [n.id, n]))
  const done = new Map(
    (
      db
        .prepare('SELECT a, b, status, typed_support AS s FROM entity_relations')
        .all() as unknown as {
        a: string
        b: string
        status: Status
        s: number
      }[]
    ).map((r) => [`${r.a}|${r.b}`, r])
  )
  const out: Candidate[] = []
  for (const l of links) {
    if (l.support < 2) continue
    const d = done.get(`${l.a}|${l.b}`)
    if (d && (d.status !== 'proposed' || l.support < d.s + 3)) continue // decided, or not much new
    const a = node.get(l.a)
    const b = node.get(l.b)
    if (!a || !b) continue
    // Sentences where both appear. Notes the owner kept away from the AI are never quoted.
    const rows = db
      .prepare(
        `SELECT n.body_text AS body FROM notes n
           JOIN note_entities x ON x.note_id = n.id AND x.entity_id = ?
           JOIN note_entities y ON y.note_id = n.id AND y.entity_id = ?
          WHERE n.llm_blocked = 0 AND ${NOT_CONFLICT} ORDER BY n.date DESC LIMIT 8`
      )
      .all(l.a, l.b) as unknown as { body: string | null }[]
    const snippets: string[] = []
    for (const r of rows) {
      const s = sentenceWith(r.body ?? '', [a.name, b.name])
      if (s) snippets.push(s)
      if (snippets.length >= 2) break
    }
    if (snippets.length === 0) continue // no sentence to judge from: leave it as a plain link
    out.push({ a, b, support: l.support, snippets })
    if (out.length >= max) break
  }
  return out
}

const Out = z.object({
  relations: z.array(
    z.object({
      id: z.number(),
      kind: z.string().max(40),
      dir: z.enum(['ab', 'ba', 'both']).default('both'),
      confidence: z.number().min(0).max(1),
      label: z.string().max(60).default('')
    })
  )
})

const SYSTEM = [
  'You label how two things in someone’s work notes relate to each other. Things are people, customers, projects, systems or places.',
  'For each numbered pair you get the sentences where both appear. Decide the relationship from what those sentences say or clearly imply; do not guess from the names alone.',
  `Use one of these kinds when it fits: ${KINDS.join(', ')}. If none fits, invent a short lowercase_snake_case kind and give a short human label (for example "advises"). Use "related" with low confidence when they only appear together.`,
  'dir: "ab" means the FIRST name is the subject (first reports_to second, first owns second); "ba" the reverse; "both" for mutual relationships (works_with, related).',
  'confidence is 0 to 1: how sure the sentences make you. Reply with ONLY a JSON object: {"relations":[{"id":number,"kind":string,"dir":"ab"|"ba"|"both","confidence":number,"label":string}]} with one entry per pair.'
].join('\n')

/** Few-shot hints from what the owner confirmed or rejected, so the next proposals follow their taste. */
function lessons(db: Db): string {
  const name = (id: string): string => id.split(':').slice(1).join(':')
  const rows = db
    .prepare(
      `SELECT a, b, kind, status FROM entity_relations WHERE status IN ('confirmed','rejected')
        ORDER BY updated_at DESC LIMIT 10`
    )
    .all() as unknown as { a: string; b: string; kind: string; status: string }[]
  if (!rows.length) return ''
  return (
    'The owner already decided these (follow their taste):\n' +
    rows
      .map((r) =>
        r.status === 'confirmed'
          ? `- ${name(r.a)} / ${name(r.b)}: ${r.kind} (confirmed)`
          : `- ${name(r.a)} / ${name(r.b)}: NOT a relationship worth showing (rejected)`
      )
      .join('\n') +
    '\n\n'
  )
}

/** Ask the model to type the strongest untyped pairs; store them as proposals. Returns how many. */
export async function proposeRelations(db: Db, llm: JsonGenerator, max = 24): Promise<number> {
  const cands = candidates(db, max)
  if (cands.length === 0) return 0
  let stored = 0
  const up = db.prepare(
    `INSERT INTO entity_relations (a, b, kind, label, dir, status, confidence, evidence, typed_support, updated_at)
     VALUES (?,?,?,?,?, 'proposed', ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(a, b) DO UPDATE SET kind = excluded.kind, label = excluded.label, dir = excluded.dir,
       confidence = excluded.confidence, evidence = excluded.evidence, typed_support = excluded.typed_support,
       updated_at = CURRENT_TIMESTAMP
     WHERE entity_relations.status = 'proposed'`
  )
  for (let i = 0; i < cands.length; i += 12) {
    const batch = cands.slice(i, i + 12)
    const user =
      lessons(db) +
      batch
        .map(
          (c, k) =>
            `Pair ${k + 1}: FIRST = ${c.a.name} (${c.a.category}); SECOND = ${c.b.name} (${c.b.category})\n` +
            c.snippets.map((s) => `  "${s}"`).join('\n')
        )
        .join('\n\n')
    const res = await llm.generateJson({
      tier: 'extract',
      feature: 'relations',
      system: SYSTEM,
      user,
      schema: Out,
      maxOut: 900,
      repair: true
    })
    for (const r of res.data.relations) {
      const c = batch[r.id - 1]
      if (!c) continue
      const kind =
        r.kind
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'related'
      // Stored with the smaller id first: flip the direction when the pair was given the other way.
      const flip = c.a.id > c.b.id
      const dir: Dir = r.dir === 'both' ? 'both' : flip ? (r.dir === 'ab' ? 'ba' : 'ab') : r.dir
      const [a, b] = pairKey(c.a.id, c.b.id)
      up.run(a, b, kind, r.label.trim(), dir, r.confidence, c.snippets[0].slice(0, 260), c.support)
      stored++
    }
  }
  return stored
}

/** The owner's decision on one pair. Editing a proposal confirms it. */
export function decide(
  db: Db,
  x: string,
  y: string,
  d: { decision: 'confirm' | 'reject'; kind?: string; label?: string; dir?: Dir }
): void {
  const [a, b] = pairKey(x, y)
  const flip = x > y
  const dir = d.dir
    ? d.dir === 'both'
      ? 'both'
      : flip
        ? d.dir === 'ab'
          ? 'ba'
          : 'ab'
        : d.dir
    : null
  const have = db.prepare('SELECT 1 FROM entity_relations WHERE a = ? AND b = ?').get(a, b)
  if (!have)
    db.prepare(
      "INSERT INTO entity_relations (a, b, kind, label, dir, status, confidence) VALUES (?,?,?,?,?, 'proposed', 1)"
    ).run(a, b, d.kind ?? 'related', d.label ?? '', dir ?? 'both')
  db.prepare(
    `UPDATE entity_relations SET status = ?, kind = coalesce(?, kind), label = coalesce(?, label),
       dir = coalesce(?, dir), confidence = CASE WHEN ? = 'confirmed' THEN 1 ELSE confidence END,
       updated_at = CURRENT_TIMESTAMP WHERE a = ? AND b = ?`
  ).run(
    d.decision === 'confirm' ? 'confirmed' : 'rejected',
    d.kind ?? null,
    d.label ?? null,
    dir,
    d.decision === 'confirm' ? 'confirmed' : 'rejected',
    a,
    b
  )
}
