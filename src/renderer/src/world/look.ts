import type { InsightItem } from '@shared/contract'

type InsightKind = InsightItem['kind']

/** How each kind of insight looks in the world: a shape, a glow colour. */
export type Shape = 'crystal' | 'cube' | 'cone' | 'ring' | 'tetra' | 'orb'

export const LOOK: Record<InsightKind, { shape: Shape; color: string; label: string }> = {
  ask: { shape: 'crystal', color: '#ffb347', label: 'Asked of you' },
  promise: { shape: 'crystal', color: '#c792ff', label: 'You promised' },
  action: { shape: 'crystal', color: '#ffd166', label: 'To do' },
  decision: { shape: 'cube', color: '#5eead4', label: 'Decision' },
  risk: { shape: 'cone', color: '#ff6b6b', label: 'Risk' },
  question: { shape: 'ring', color: '#6ec6ff', label: 'Question' },
  change: { shape: 'tetra', color: '#ff9f6e', label: 'Change' },
  fact: { shape: 'orb', color: '#9aa8ff', label: 'Fact' }
}

export type Zone = 'meeting' | 'email' | 'chat'

/** Which part of the island an insight lives in, by where it came from. */
export const zoneOf = (sourceType: string): Zone =>
  sourceType === 'email' ? 'email' : sourceType === 'chat' ? 'chat' : 'meeting'

/** Stable 0..1 numbers from a string, so an insight keeps its spot between visits. */
export function hash01(s: string, salt = 0): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % 100000) / 100000
}
