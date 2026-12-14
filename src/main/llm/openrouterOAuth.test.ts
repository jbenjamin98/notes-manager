import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { OpenRouterOAuth, OpenRouterAuthError } from './openrouterOAuth'

/** Plays the browser: opens the callback URL the app gave OpenRouter, with a code (or a denial). */
function browser(code: string | null): (url: string) => void {
  return (url) => {
    const u = new URL(url)
    const cb = u.searchParams.get('callback_url')!
    setTimeout(() => void fetch(code ? `${cb}/?code=${code}` : `${cb}/?error=denied`), 10)
  }
}

describe('OpenRouter sign-in (OAuth with PKCE)', () => {
  it('sends a PKCE challenge, trades the code for a key with the matching verifier, and saves it', async () => {
    let saved: string | null = null
    let authUrl: URL | null = null
    let exchange: { code: string; code_verifier: string; code_challenge_method: string } | null =
      null
    const go = browser('CODE123')
    const oauth = new OpenRouterOAuth({
      preferredPorts: [],
      saveKey: (k) => (saved = k),
      openExternal: (u) => {
        authUrl = new URL(u)
        go(u)
      },
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        if (String(url) === 'https://openrouter.ai/api/v1/auth/keys') {
          exchange = JSON.parse(String(init?.body))
          return new Response(JSON.stringify({ key: 'sk-or-v1-abc' }), { status: 200 })
        }
        return fetch(url as string, init) // the browser's callback hit
      }) as typeof fetch
    })
    await oauth.connect(5000)
    expect(saved).toBe('sk-or-v1-abc')
    expect(authUrl!.origin + authUrl!.pathname).toBe('https://openrouter.ai/auth')
    expect(authUrl!.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authUrl!.searchParams.get('callback_url')).toMatch(/^http:\/\/localhost:\d+$/)
    expect(exchange!.code).toBe('CODE123')
    const challenge = createHash('sha256')
      .update(exchange!.code_verifier)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    expect(challenge).toBe(authUrl!.searchParams.get('code_challenge'))
  })

  it('reports a declined sign-in and saves nothing', async () => {
    let saved = false
    const go = browser(null)
    const oauth = new OpenRouterOAuth({
      preferredPorts: [],
      saveKey: () => (saved = true),
      openExternal: go
    })
    await expect(oauth.connect(5000)).rejects.toMatchObject({ code: 'denied' })
    expect(saved).toBe(false)
  })

  it('can be cancelled, and refuses a second sign-in while one is open', async () => {
    const oauth = new OpenRouterOAuth({
      preferredPorts: [],
      saveKey: () => undefined,
      openExternal: () => undefined
    })
    const first = oauth.connect(5000)
    await new Promise((r) => setTimeout(r, 50))
    await expect(oauth.connect(5000)).rejects.toMatchObject({ code: 'busy' })
    oauth.cancel()
    await expect(first).rejects.toBeInstanceOf(OpenRouterAuthError)
  })

  it('surfaces a failed key exchange', async () => {
    const go = browser('BAD')
    const oauth = new OpenRouterOAuth({
      preferredPorts: [],
      saveKey: () => undefined,
      openExternal: go,
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) =>
        String(url).includes('/auth/keys')
          ? new Response(JSON.stringify({ error: { message: 'bad code' } }), { status: 400 })
          : fetch(url as string, init)) as typeof fetch
    })
    await expect(oauth.connect(5000)).rejects.toMatchObject({
      code: 'exchange',
      message: expect.stringContaining('bad code')
    })
  })
})
