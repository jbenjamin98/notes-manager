import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../db'
import { Vault } from '../vault/vault'
import { autoFileInsights, listFiled, markFiledReviewed, unfile } from './accept'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

const NOW = new Date('2026-11-16T10:00:00')
const row = (id: string, kind: string, type: string, conf: number): string =>
  `('${id}','${kind}','Text of ${id}',null,null,${conf},'${type}','{}','Email · ${id} · Nov 14','','2026-11-14T15:00:00Z','k${id}')`

describe('filing knowledge from email and chat without a review', () => {
  it('files decisions and facts with an Auto mark, leaves actions and meeting items alone', async () => {
    const root = mkdtempSync(join(tmpdir(), 'nm-auto-'))
    dirs.push(root)
    mkdirSync(join(root, 'notes'), { recursive: true })
    const db = openDb(':memory:')
    const vault = new Vault(db, root, () => ['Me'])
    db.prepare(
      `INSERT INTO insights (id, kind, text, owner, due, confidence, source_type, source_ref, source_label, source_snippet, source_at, dedupe_key)
       VALUES ${[
         row('d1', 'decision', 'email', 0.9),
         row('f1', 'fact', 'chat', 0.7),
         row('low', 'risk', 'email', 0.4),
         row('a1', 'ask', 'email', 0.9),
         row('m1', 'decision', 'meeting', 0.9)
       ].join(',')}`
    ).run()

    expect(await autoFileInsights(db, vault, NOW)).toBe(2)
    const status = (id: string): string =>
      (db.prepare('SELECT status FROM insights WHERE id = ?').get(id) as { status: string }).status
    expect([status('d1'), status('f1'), status('a1'), status('m1'), status('low')]).toEqual([
      'accepted',
      'accepted',
      'new',
      'new',
      'new'
    ])

    const filed = await listFiled(db, vault)
    expect(filed.map((f) => [f.id, f.state]).sort()).toEqual([
      ['d1', 'pending'],
      ['f1', 'pending']
    ])
    const text = readFileSync(join(root, filed[0].path), 'utf8')
    expect(text).toContain('==Auto== **Decision:** Text of d1')

    await markFiledReviewed(db, vault, 'd1')
    expect((await listFiled(db, vault)).find((f) => f.id === 'd1')?.state).toBe('reviewed')
    expect(readFileSync(join(root, filed[0].path), 'utf8')).toContain('- **Decision:** Text of d1')

    await unfile(db, vault, 'f1')
    expect((await listFiled(db, vault)).map((f) => f.id)).toEqual(['d1'])
    expect(readFileSync(join(root, filed[0].path), 'utf8')).not.toContain('Text of f1')
    expect(status('f1')).toBe('dismissed')
  })
})
