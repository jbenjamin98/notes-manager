import { describe, expect, it } from 'vitest'
import { readField, writeField } from './fields'

describe('task fields in text', () => {
  it('sets, replaces, orders and clears', () => {
    let t = 'Send the deck'
    t = writeField(t, 'priority', 'High')
    t = writeField(t, 'due', '2026-12-01')
    expect(t).toBe('Send the deck | due:2026-12-01 | priority:High')
    t = writeField(t, 'due', '2026-12-09')
    expect(readField(t, 'due')).toBe('2026-12-09')
    expect(writeField(t, 'priority', null)).toBe('Send the deck | due:2026-12-09')
    expect(readField('x', 'est')).toBeNull()
  })
})
