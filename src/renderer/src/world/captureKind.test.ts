import { describe, expect, it } from 'vitest'
import { guessKind } from './captureKind'

describe('mailbox: task or note', () => {
  it('short single lines are tasks, long or multi-line text is a note', () => {
    expect(guessKind('Send Priya the deck by Friday')).toBe('task')
    expect(guessKind('Ideas:\n- one\n- two')).toBe('note')
    expect(guessKind('x'.repeat(200))).toBe('note')
  })
})
