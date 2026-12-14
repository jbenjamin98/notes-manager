/**
 * The Co-Pilot. There is one: it looks like the owner's own avatar and writes like the owner.
 * The look is the 3D avatar (a portrait in small places, the full model in the 3D world); the
 * voice is the writing-style guide learned from the owner's own notes, email and chat (see
 * main/voice). Fixed phrases for the messages it sends on its own cost nothing to produce.
 */
export type PersonaId = 'me'

export interface Persona {
  id: PersonaId
  name: string
  tagline: string
  /** Appended to prompts. Short on purpose. */
  tone: string
  /** Who is speaking and how: used on every reply. Includes the style guide once one is learned. */
  voice: string
  /** Accent colours of the portrait ring and the message bubbles. */
  colors: [string, string]
  /** Phrases for proactive messages. `{n}` etc. are filled in by `fill`. */
  say: {
    brief: string
    briefClear: string
    pre: string
    overdue: string
    reply: string
    meet: string
    eod: string
    eodClear: string
  }
}

const BASE_VOICE = [
  'You are the user’s Co-Pilot: a calm, capable chief of staff.',
  'Lead with the one thing that matters most and why, then the order you would do things in. Say "I would" and give an actual recommendation; flag the risk nobody mentioned.',
  'Plain words, short sentences, no jargon, no filler, no flattery.'
].join(' ')

const MAX_GUIDE = 1800
let styleGuide = ''

/** The learned writing style (main process). Empty means "no style learned yet". */
export function setStyleGuide(guide: string): void {
  styleGuide = guide.trim().slice(0, MAX_GUIDE)
}

const COPILOT: Persona = {
  id: 'me',
  name: 'Co-Pilot',
  tagline: 'Your avatar. Writes the way you do.',
  tone: 'Calm, composed and direct. Writes the way the user writes.',
  voice: BASE_VOICE,
  colors: ['#6366f1', '#a78bfa'],
  say: {
    brief:
      'Good morning. {tasks} on today’s list{meeting}. Start with the one that unblocks others.',
    briefClear: 'Good morning. Nothing is due today{meeting}. A good day to get ahead.',
    pre: '“{title}” starts in {mins} minutes. {prep}',
    overdue: '{n} overdue: “{first}”{more}. Worth a decision today: do it, move it, or drop it.',
    reply: 'You may owe {who} a reply: “{subject}”, waiting {days}.',
    meet: 'Gemini’s notes for “{title}” are in. I added them to your meeting note.',
    eod: 'Day’s end. {done} done, {left} still open. Tomorrow: {next}.',
    eodClear: 'Day’s end. {done} done and nothing left open. Well played.'
  }
}

export const PERSONAS: Record<PersonaId, Persona> = { me: COPILOT }
export const PERSONA_IDS = Object.keys(PERSONAS) as PersonaId[]

/** The Co-Pilot (the id is accepted for old settings and ignored). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function personaFor(_id?: string): Persona {
  return styleGuide
    ? {
        ...COPILOT,
        voice: `${BASE_VOICE}\nWrite the way the user writes. Their style guide (describe nothing from it, just write like this):\n${styleGuide}`
      }
    : COPILOT
}

/** Fill `{name}` placeholders. Unknown ones are left out rather than shown raw. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template
    .replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''))
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
