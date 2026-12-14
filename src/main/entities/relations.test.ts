import { describe, expect, it } from 'vitest'
import { openDb } from '../db'
import { decide, listRelations, proposeRelations, relationGraph } from './relations'
import type { JsonRequest, JsonResult } from '../llm/router'

function seed(): ReturnType<typeof openDb> {
  const db = openDb(':memory:')
  const ent = db.prepare('INSERT INTO entities (id, name, category) VALUES (?,?,?)')
  ent.run('person:priya', 'Priya', 'person')
  ent.run('customer:acme', 'Acme', 'customer')
  ent.run('person:sam', 'Sam', 'person')
  const note = db.prepare(
    'INSERT INTO notes (id, file_path, title, type, date, body_text, llm_blocked) VALUES (?,?,?,?,?,?,0)'
  )
  const link = db.prepare(
    'INSERT INTO note_entities (note_id, entity_id, mention_count, source) VALUES (?,?,1,?)'
  )
  for (let i = 1; i <= 3; i++) {
    note.run(
      `n${i}`,
      `n${i}.md`,
      `N${i}`,
      'meeting',
      `2026-11-0${i}`,
      `Priya is the account lead for Acme. Sam joined.`
    )
    link.run(`n${i}`, 'person:priya', 'deterministic')
    link.run(`n${i}`, 'customer:acme', 'deterministic')
  }
  note.run('n4', 'n4.md', 'N4', 'meeting', '2026-11-04', 'Sam met Priya once.')
  link.run('n4', 'person:sam', 'deterministic')
  link.run('n4', 'person:priya', 'deterministic')
  return db
}
const fakeLlm = (
  kind: string
): { generateJson: <T>(r: JsonRequest<T>) => Promise<JsonResult<T>> } => ({
  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const data = req.schema.parse({
      relations: [{ id: 1, kind, dir: 'ab', confidence: 0.8, label: '' }]
    })
    return { data, provider: 'x' as never, model: 'm', cached: false }
  }
})

describe('relationships', () => {
  it('links pairs seen together and hides one-off mentions', () => {
    const g = relationGraph(seed())
    expect(g.edges).toHaveLength(1)
    expect(g.edges[0].support).toBe(3)
    expect(g.nodes.map((n) => n.name).sort()).toEqual(['Acme', 'Priya'])
  })

  it('proposes a type, keeps the direction, and lets the owner confirm or reject', async () => {
    const db = seed()
    expect(await proposeRelations(db, fakeLlm('customer_of'))).toBe(1)
    const r = listRelations(db)[0]
    expect(r).toMatchObject({
      a: 'customer:acme',
      b: 'person:priya',
      kind: 'customer_of',
      status: 'proposed'
    })
    // The subject is the stored first entity (Acme).
    expect(r.dir).toBe('ab')
    decide(db, 'person:priya', 'customer:acme', {
      decision: 'confirm',
      kind: 'works_with',
      dir: 'both'
    })
    expect(listRelations(db)[0]).toMatchObject({
      status: 'confirmed',
      kind: 'works_with',
      dir: 'both'
    })
    // A decided pair is not proposed again.
    expect(await proposeRelations(db, fakeLlm('owns'))).toBe(0)
    decide(db, 'person:priya', 'customer:acme', { decision: 'reject' })
    expect(relationGraph(db).edges).toHaveLength(0)
  })
})
