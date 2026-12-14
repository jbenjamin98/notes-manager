import { z } from 'zod'
import type { Db } from '../db'
import type { Vault } from '../vault/vault'
import type { JsonGenerator } from '../assistant/assistant'
import type { MailBody } from '../google/mailBody'
import { cleanEmail } from '../insights/clean'
import { setStyleGuide } from '../../shared/personas'

/**
 * The owner's writing style: learned from what they wrote themselves (notes, sent email, chat),
 * kept as a short plain-text guide in system/writing-style.txt (so it travels with the vault and
 * can be edited), and added to the Co-Pilot's prompts so replies and drafts sound like them.
 * Samples are read in memory for the one learning call and are never stored.
 */
export const STYLE_FILE = 'writing-style.txt'
const META_KEY = 'voice.generatedFor'
export const MIN_SAMPLES = 8
const RELEARN_DAYS = 30

export interface Sample {
  text: string
  /** Who or what it was written to: a chat space, an email subject, a note title. */
  to: string
}
export interface Samples {
  email: Sample[]
  chat: Sample[]
  notes: Sample[]
}
export interface SampleCounts {
  email: number
  chat: number
  notes: number
}

export const countOf = (s: Samples): SampleCounts => ({
  email: s.email.length,
  chat: s.chat.length,
  notes: s.notes.length
})

const excluded = (exclude: string[], ...parts: string[]): boolean => {
  const hay = parts.join('\n').toLowerCase()
  return exclude.some((x) => x.trim() && hay.includes(x.trim().toLowerCase()))
}

/** What the owner wrote, minus anything on the exclude list (people, folders, words). */
export function collectSamples(
  db: Db,
  exclude: string[],
  mail: MailBody[] = [],
  selfEmail: string | null = null
): Samples {
  const email: Sample[] = []
  for (const t of mail)
    for (const m of t.messages) {
      if (!selfEmail || m.fromEmail.toLowerCase() !== selfEmail.toLowerCase()) continue
      const text = cleanEmail(m.text).trim()
      if (text.length < 60 || excluded(exclude, t.subject, text)) continue
      email.push({ text: text.slice(0, 700), to: t.subject.slice(0, 60) })
    }
  const chat = (
    db
      .prepare(
        `SELECT text, space_name AS name, space_type AS type FROM chat_messages
          WHERE from_me = 1 AND length(text) >= 25 ORDER BY created_at DESC LIMIT 120`
      )
      .all() as { text: string; name: string; type: string }[]
  )
    .filter((r) => !excluded(exclude, r.name, r.text))
    .slice(0, 40)
    .map((r) => ({
      text: r.text.slice(0, 240),
      to: r.type === 'dm' ? `direct message with ${r.name}` : r.name
    }))
  const notes = (
    db
      .prepare(
        `SELECT title, file_path AS path, body_text AS body FROM notes
          WHERE type = 'adhoc' AND llm_blocked = 0 AND length(coalesce(body_text,'')) >= 300
          ORDER BY updated_at DESC LIMIT 30`
      )
      .all() as { title: string; path: string; body: string }[]
  )
    .filter((r) => !excluded(exclude, r.title, r.path, r.body))
    .slice(0, 6)
    .map((r) => ({ text: r.body.slice(0, 700), to: r.title.slice(0, 60) }))
  return { email: email.slice(0, 12), chat, notes }
}

const Out = z.object({ guide: z.string() })

const SYSTEM = [
  'You study samples of how ONE person writes and produce a style guide that another writer can follow to write exactly like them.',
  'Samples come from three channels (email, chat, notes), each labelled with who it was written to.',
  'Write the guide in at most 1300 characters, in short labelled lines: Overall; Email; Chat; Notes; How it changes with the audience (casual with teammates, careful with customers or executives, with what changes); Habits (openers and sign-offs, contractions, punctuation, capitalisation, emoji, length, favourite and avoided words).',
  'Describe patterns only. Never repeat names of people, companies or projects, and never include facts or content from the samples: only generic style, and short generic phrases such as greetings and sign-offs.',
  'Reply with ONLY a JSON object: {"guide": string}.'
].join('\n')

const render = (s: Samples): string =>
  (['email', 'chat', 'notes'] as const)
    .map(
      (k) => `## ${k.toUpperCase()}\n` + s[k].map((x) => `(to: ${x.to})\n${x.text}`).join('\n---\n')
    )
    .join('\n\n')

export async function learnStyle(llm: JsonGenerator, samples: Samples): Promise<string> {
  const res = await llm.generateJson({
    tier: 'extract',
    feature: 'voice',
    system: SYSTEM,
    user: render(samples),
    schema: Out,
    maxOut: 600,
    repair: true
  })
  return res.data.guide.trim().slice(0, 1800)
}

const kvGet = (db: Db, k: string): string | null =>
  (db.prepare('SELECT value FROM kv WHERE key = ?').get(k) as { value: string } | undefined)
    ?.value ?? null
const kvSet = (db: Db, k: string, v: string): void => {
  db.prepare(
    'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(k, v)
}

export async function loadStyle(
  vault: Vault
): Promise<{ guide: string; updatedAt: string | null }> {
  const f = await vault.readSystemFile(STYLE_FILE)
  setStyleGuide(f?.text ?? '')
  return { guide: f?.text ?? '', updatedAt: f?.updatedAt ?? null }
}

/** Save a guide (generated or edited by hand) and start using it. */
export async function saveStyle(
  db: Db,
  vault: Vault,
  guide: string,
  generated = false
): Promise<void> {
  const text = guide.trim().slice(0, 1800)
  await vault.writeSystemFile(STYLE_FILE, text)
  setStyleGuide(text)
  // Remember what the app wrote, so a later refresh never overwrites your own edits.
  if (generated) kvSet(db, META_KEY, text)
}

/**
 * Re-learn on its own when there is no guide yet or the learned one is a month old, but never over
 * something you edited by hand.
 */
export async function shouldRelearn(db: Db, vault: Vault, now = new Date()): Promise<boolean> {
  // At most one automatic try a day (reading sent mail is not free).
  const tried = Number(kvGet(db, 'voice.lastTry') ?? 0)
  if (now.getTime() - tried < 86_400_000) return false
  const f = await vault.readSystemFile(STYLE_FILE)
  if (!f || !f.text.trim()) return true
  if (kvGet(db, META_KEY) !== f.text) return false // edited by hand
  return now.getTime() - Date.parse(f.updatedAt) > RELEARN_DAYS * 86_400_000
}

export interface LearnDeps {
  db: Db
  vault: Vault
  llm: JsonGenerator
  exclude: string[]
  /** Read email threads in memory (only given when reading mail is allowed). */
  mailBodies?: (ids: string[]) => Promise<MailBody[]>
}

/** Collect samples, learn the guide, save it. Throws a readable message when there is too little. */
export async function learnAndSave(d: LearnDeps): Promise<{ guide: string; counts: SampleCounts }> {
  kvSet(d.db, 'voice.lastTry', String(Date.now()))
  let mail: MailBody[] = []
  const self = kvGet(d.db, 'gmail.selfEmail')
  if (d.mailBodies && self) {
    const ids = (
      d.db
        .prepare(
          'SELECT id FROM email_threads WHERE in_sent = 1 ORDER BY last_message_at DESC LIMIT 12'
        )
        .all() as { id: string }[]
    ).map((r) => r.id)
    if (ids.length) mail = await d.mailBodies(ids).catch(() => [])
  }
  const samples = collectSamples(d.db, d.exclude, mail, self)
  const counts = countOf(samples)
  if (counts.email + counts.chat + counts.notes < MIN_SAMPLES)
    throw new Error(
      `There is not enough of your own writing to learn from yet (found ${counts.email} emails, ${counts.chat} chat messages, ${counts.notes} notes; need about ${MIN_SAMPLES}).`
    )
  const guide = await learnStyle(d.llm, samples)
  if (!guide) throw new Error('The AI did not return a style guide. Try again.')
  await saveStyle(d.db, d.vault, guide, true)
  return { guide, counts }
}
