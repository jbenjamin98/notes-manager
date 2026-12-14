import { describe, it, expect } from 'vitest'
import { AI_PROFILE, fitContext } from './aiProfile'

describe('AI profile', () => {
  it('is the generous setting: the larger model, lookups, follow-ups and a day brief', () => {
    expect(AI_PROFILE.askTier).toBe('chat')
    expect(AI_PROFILE.actionTier).toBe('chat')
    expect(AI_PROFILE.agentSteps).toBeGreaterThanOrEqual(4)
    expect(AI_PROFILE.followups).toBe(true)
    expect(AI_PROFILE.proactive).toBe(true)
  })

  it('trims context to a budget at a natural edge and says so', () => {
    const text = 'Line one is here.\nLine two is here.\nLine three is here.\nLine four is here.'
    expect(fitContext(text, 1000)).toBe(text)
    const cut = fitContext(text, 45)
    expect(cut.length).toBeLessThan(text.length)
    expect(cut.endsWith('[…shortened]')).toBe(true)
    expect(cut).not.toContain('Line four')
  })
})
