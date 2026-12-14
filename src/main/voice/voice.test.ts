import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { openDb } from '../db'
import type { MailBody } from '../google/mailBody'
import { Vault } from '../vault/vault'
import { personaFor, setStyleGuide } from '../../shared/personas'
import { collectSamples, learnAndSave, loadStyle, saveStyle, shouldRelearn } from './voice'

const dirs: string[] = []
afterEach(() => {
  setStyleGuide('')
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})
const setup = (): { db: ReturnType<typeof openDb>; vault: Vault } => {
  const root = mkdtempSync(join(tmpdir(), 'nm-voice-'))
  dirs.push(root)
  mkdirSync(join(root, 'notes'), { recursive: true })
  const db = openDb(':memory:')
  const vault = new Vault(db, root, () => ['Me'])
  return { db, vault }
}
const LONG = 'Thanks for sending this over, I will take a look this afternoon and reply.'
const sent = (subject: string, text: string, from = 'me@x.com'): MailBody => ({
  threadId: subject,
  subject,
  messages: [{ id: subject, from: 'Me', fromEmail: from, at: '', text }]
})
/** Nine sent emails, found the way the app finds them: my address plus threads I wrote in. */
const sentMail = (db: ReturnType<typeof openDb>): ((ids: string[]) => Promise<MailBody[]>) => {
  db.prepare("INSERT INTO kv (key, value) VALUES ('gmail.selfEmail', 'me@x.com')").run()
  db.prepare(
    "INSERT INTO email_threads (id, subject, last_message_at, in_sent) VALUES ('t', 'S', '2026-11-13T10:00', 1)"
  ).run()
  return async () => Array.from({ length: 9 }, (_, i) => sent('Budget ' + i, LONG + ' ' + i))
}

describe('writing style', () => {
  it('collects only my own writing and drops anything on the exclude list', () => {
    const { db } = setup()
    const mail = [sent('Priya', LONG), sent('HR Confidential', LONG), sent('Joe', 'too short')]
    const s = collectSamples(db, ['hr confidential'], mail, 'me@x.com')
    expect(s.email.map((x) => x.to)).toEqual(['Priya'])
  })

  it('reads sent email in memory and skips other people’s messages', () => {
    const { db } = setup()
    const s = collectSamples(
      db,
      [],
      [
        {
          threadId: 't',
          subject: 'Budget',
          messages: [
            { id: '1', from: 'Me', fromEmail: 'me@x.com', at: '', text: LONG + ' Regards' },
            { id: '2', from: 'Sam', fromEmail: 'sam@x.com', at: '', text: LONG + ' from Sam' }
          ]
        }
      ],
      'me@x.com'
    )
    expect(s.email).toHaveLength(1)
    expect(s.email[0].to).toBe('Budget')
  })

  it('learns a guide, saves it in the vault, and the Co-Pilot uses it', async () => {
    const { db, vault } = setup()
    const mailBodies = sentMail(db)
    let seen = ''
    const llm = {
      generateJson: async <T>(req: { user: string; schema: z.ZodType<T> }) => {
        seen = req.user
        return { data: req.schema.parse({ guide: 'Short, dry, no exclamation marks.' }) }
      }
    } as unknown as Parameters<typeof learnAndSave>[0]['llm']
    const r = await learnAndSave({ db, vault, llm, exclude: [], mailBodies })
    expect(r.counts.email).toBe(9)
    expect(seen).toContain('## EMAIL')
    expect((await loadStyle(vault)).guide).toBe('Short, dry, no exclamation marks.')
    expect(personaFor().voice).toContain('Short, dry')
  })

  it('refuses to learn from too little, and never overwrites a hand edit', async () => {
    const { db, vault } = setup()
    const llm = { generateJson: async () => ({ data: { guide: 'x' } }) } as never
    await expect(learnAndSave({ db, vault, llm, exclude: [] })).rejects.toThrow(/not enough/)
    // learned once, then edited by hand: no automatic refresh, even a year later
    await saveStyle(db, vault, 'Learned.', true)
    const later = new Date(Date.now() + 400 * 86_400_000)
    db.prepare("DELETE FROM kv WHERE key = 'voice.lastTry'").run()
    expect(await shouldRelearn(db, vault, later)).toBe(true)
    await saveStyle(db, vault, 'My own words.')
    expect(await shouldRelearn(db, vault, later)).toBe(false)
  })
})
