import { describe, it, expect } from 'vitest'
import { BridgeError } from './bridge'
import { isRateLimited } from './rateLimit'

describe('isRateLimited', () => {
  it('recognises script errors by type, not wording', () => {
    expect(isRateLimited(new BridgeError('rate-limited', 'whatever'))).toBe(true)
    expect(isRateLimited(new BridgeError('needs-login', 'sign in'))).toBe(false)
  })

  it('still understands a plain message that lost its type', () => {
    expect(isRateLimited(new Error('Google is limiting how fast mail can be read'))).toBe(true)
    expect(isRateLimited(new Error('network down'))).toBe(false)
    expect(isRateLimited(undefined)).toBe(false)
  })
})
