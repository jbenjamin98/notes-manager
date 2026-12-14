import { describe, expect, it } from 'vitest'
import { openDb } from '../../db'
import { localRoute } from './router'

describe('local router', () => {
  it('answers calendar lookups with no model, and leaves the rest to it', () => {
    const db = openDb(':memory:')
    expect(localRoute(db, 'What do I have on the calendar next?')).toBeNull()
    expect(localRoute(db, 'when is my next meeting?')?.text).toContain('no upcoming')
    expect(localRoute(db, 'Summarize the Acme project')).toBeNull()
  })
})
