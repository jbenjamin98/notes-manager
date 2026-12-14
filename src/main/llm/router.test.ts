import { describe, it, expect, afterEach } from 'vitest'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { z } from 'zod'
import { openDb } from '../db'
import { LlmRouter, LlmUnavailable, type LlmConfig } from './router'
import { parseDurationMs, parseLimits, parseRetryAfter } from './providers'

interface Step {
  status?: number
  headers?: Record<string, string>
  /** The JSON text the model "wrote" (success only). */
  text?: string
  delayMs?: number
}
type Seen = { path: string; headers: IncomingMessage['headers']; body: Record<string, unknown> }

/** A fake OpenRouter on a local port. It plays back a script, then answers {"ok":true}. */
async function fakeOpenRouter(): Promise<{
  base: string
  script: Step[]
  seen: Seen[]
  server: Server
}> {
  const script: Step[] = []
  const seen: Seen[] = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      seen.push({ path: req.url!, headers: req.headers, body: JSON.parse(raw || '{}') })
      const step = script.shift() ?? { status: 200, text: '{"ok":true}' }
      setTimeout(() => {
        res.statusCode = step.status ?? 200
        for (const [k, v] of Object.entries(step.headers ?? {})) res.setHeader(k, v)
        res.setHeader('content-type', 'application/json')
        if ((step.status ?? 200) >= 400) {
          res.end(JSON.stringify({ error: { message: 'scripted failure' } }))
          return
        }
        res.end(
          JSON.stringify({
            choices: [{ message: { content: step.text ?? '{"ok":true}' } }],
            usage: { prompt_tokens: 13, completion_tokens: 5 }
          })
        )
      }, step.delayMs ?? 0)
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  return { base: `http://127.0.0.1:${port}`, script, seen, server }
}

const schema = z.object({ answer: z.string(), n: z.number() })
const ok = (answer = 'hi', n = 1): string => JSON.stringify({ answer, n })
const req = { tier: 'chat' as const, system: 'sys', user: 'hello', schema }

describe('LlmRouter against a fake OpenRouter', () => {
  const servers: Server[] = []
  afterEach(async () => {
    while (servers.length) await new Promise((r) => servers.pop()!.close(r))
  })

  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  async function setup(
    opts: {
      key?: string | null
      enabled?: boolean
      timeoutMs?: number
      models?: LlmConfig['models']
      dailyBudget?: number
    } = {}
  ) {
    const fake = await fakeOpenRouter()
    servers.push(fake.server)
    const db = openDb(':memory:')
    const clock = { t: Date.now() }
    const cfg: LlmConfig = {
      enabled: opts.enabled ?? true,
      models: opts.models,
      baseUrls: { openrouter: fake.base }
    }
    const key = opts.key === undefined ? 'OR-KEY' : opts.key
    const router = new LlmRouter({
      db,
      getConfig: () => cfg,
      getKey: () => key,
      dailyBudget: () => opts.dailyBudget ?? 0,
      now: () => clock.t,
      timeoutMs: opts.timeoutMs
    })
    return { fake, db, router, clock, cfg }
  }

  it('calls OpenRouter with the signed-in key and the right model per tier, and logs usage', async () => {
    const { fake, db, router } = await setup()
    fake.script.push({ text: ok('hello') })
    const r = await router.generateJson(req)
    expect(r).toMatchObject({
      data: { answer: 'hello' },
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-4.5',
      cached: false
    })
    const call = fake.seen[0]
    expect(call.path).toBe('/chat/completions')
    expect(call.headers.authorization).toBe('Bearer OR-KEY')
    expect(call.body.model).toBe('anthropic/claude-sonnet-4.5')
    expect(JSON.stringify(call.body.messages)).toContain('"system"')
    expect(db.prepare('SELECT provider, ok, tokens_in, tokens_out FROM llm_usage').all()).toEqual([
      { provider: 'openrouter', ok: 1, tokens_in: 13, tokens_out: 5 }
    ])
    fake.script.push({ text: ok() })
    await router.generateJson({ ...req, tier: 'extract' })
    expect(fake.seen[1].body.model).toBe('openai/gpt-4o-mini')
  })

  it('uses the models the user picked in Settings', async () => {
    const { fake, router } = await setup({
      models: { openrouter: { chat: 'google/gemini-2.5-pro' } }
    })
    fake.script.push({ text: ok() })
    await router.generateJson(req)
    expect(fake.seen[0].body.model).toBe('google/gemini-2.5-pro')
  })

  it('asks the model to repair invalid output once, with the exact problems, then succeeds', async () => {
    const { fake, router } = await setup()
    fake.script.push({ text: '```json\n{"answer": 5}\n```' }, { text: ok('fixed', 2) })
    const r = await router.generateJson(req)
    expect(r.data).toEqual({ answer: 'fixed', n: 2 })
    expect(fake.seen).toHaveLength(2)
    const repair = JSON.stringify(fake.seen[1].body)
    expect(repair).toContain('That was invalid')
    expect(repair).toContain('answer')
  })

  it('gives up on output that cannot be repaired, and skips the repair when asked to', async () => {
    const { fake, router } = await setup()
    fake.script.push({ text: 'not json at all' }, { text: 'still not json' })
    await expect(router.generateJson(req)).rejects.toBeInstanceOf(LlmUnavailable)
    fake.script.push({ text: 'not json' }, { text: ok('would have been repaired') })
    const before = fake.seen.length
    await expect(router.generateJson({ ...req, repair: false })).rejects.toBeInstanceOf(
      LlmUnavailable
    )
    expect(fake.seen.length - before).toBe(1)
  })

  it('cools down on a 429, remembers it, then recovers', async () => {
    const { fake, router, clock } = await setup()
    fake.script.push({ status: 429, headers: { 'retry-after': '30' } })
    await expect(router.generateJson(req)).rejects.toBeInstanceOf(LlmUnavailable)
    expect(router.status().providers[0].state).toBe('cooldown')
    await expect(router.generateJson(req)).rejects.toMatchObject({ reason: 'busy' })
    expect(fake.seen).toHaveLength(1) // not asked again during the cooldown
    clock.t += 31_000
    fake.script.push({ text: ok('back') })
    expect((await router.generateJson(req)).data.answer).toBe('back')
  })

  it('treats a rejected key (401) as a long cooldown until the user connects again', async () => {
    const { fake, router } = await setup()
    fake.script.push({ status: 401 })
    await expect(router.generateJson(req)).rejects.toBeInstanceOf(LlmUnavailable)
    expect(router.status().providers[0].state).toBe('auth-failed')
    await expect(router.generateJson(req)).rejects.toMatchObject({ reason: 'busy' })
    expect(fake.seen).toHaveLength(1)
    router.resetHealth('openrouter') // a new sign-in
    fake.script.push({ text: ok('new key') })
    expect((await router.generateJson(req)).data.answer).toBe('new key')
  })

  it('opens a circuit breaker after repeated server errors, then recovers', async () => {
    const { fake, router, clock } = await setup()
    fake.script.push({ status: 500 }, { status: 500 }, { status: 500 })
    for (let i = 0; i < 3; i++)
      await expect(router.generateJson(req)).rejects.toBeInstanceOf(LlmUnavailable)
    expect(fake.seen).toHaveLength(3)
    await expect(router.generateJson(req)).rejects.toMatchObject({ reason: 'busy' })
    expect(fake.seen).toHaveLength(3)
    clock.t += 2 * 60_000 + 1000
    fake.script.push({ text: ok('recovered') })
    expect((await router.generateJson(req)).data.answer).toBe('recovered')
  })

  it('respects a per-minute allowance using the persisted usage log', async () => {
    const { fake, db, router, clock } = await setup()
    const ins = db.prepare('INSERT INTO llm_usage (provider, model, ts, ok) VALUES (?,?,?,1)')
    for (let i = 0; i < 60; i++) ins.run('openrouter', 'm', clock.t - 5000)
    await expect(router.generateJson(req)).rejects.toMatchObject({ reason: 'busy' })
    expect(fake.seen).toHaveLength(0)
  })

  it('reports why it cannot call: disabled, not connected, failed', async () => {
    await expect((await setup({ enabled: false })).router.generateJson(req)).rejects.toMatchObject({
      reason: 'disabled'
    })
    const none = await setup({ key: null })
    await expect(none.router.generateJson(req)).rejects.toMatchObject({ reason: 'no-key' })
    expect(none.router.status().providers[0].state).toBe('no-key')
    const f = await setup()
    f.fake.script.push({ status: 500 })
    await expect(f.router.generateJson(req)).rejects.toMatchObject({
      reason: 'failed',
      message: expect.stringContaining('openrouter')
    })
  })

  it('caches repeated questions for an hour, but never caches when no cacheKey is given', async () => {
    const { fake, router } = await setup()
    fake.script.push({ text: ok('first') })
    const a = await router.generateJson({ ...req, cacheKey: 'q1' })
    const b = await router.generateJson({ ...req, cacheKey: 'q1' })
    expect([a.cached, b.cached]).toEqual([false, true])
    expect(b.data.answer).toBe('first')
    expect(fake.seen).toHaveLength(1)
    fake.script.push({ text: ok('fresh') })
    expect((await router.generateJson(req)).data.answer).toBe('fresh')
  })

  it('passes the output limit to the model', async () => {
    const { fake, router } = await setup()
    fake.script.push({ text: ok() })
    await router.generateJson({ ...req, maxOut: 321 })
    expect(fake.seen[0].body.max_tokens).toBe(321)
  })

  it('records what each call was for, for the spend meter', async () => {
    const { fake, router } = await setup()
    fake.script.push({ text: ok('a') }, { text: ok('b') })
    await router.generateJson({ ...req, feature: 'ask' })
    await router.generateJson({ ...req, feature: 'action:summarize-note' })
    expect(
      router
        .usageByFeature()
        .map((u) => u.feature)
        .sort()
    ).toEqual(['action:summarize-note', 'ask'])
    expect(router.usageByFeature()[0].tokens).toBe(18)
  })

  it('has no daily cap by default, and stops at an optional one while cached answers stay free', async () => {
    const free = await setup()
    for (let i = 0; i < 5; i++) free.fake.script.push({ text: ok() })
    for (let i = 0; i < 5; i++) await free.router.generateJson(req)
    expect(free.router.budget().limit).toBe(0)

    const { fake, router } = await setup({ dailyBudget: 25 })
    fake.script.push({ text: ok('first') }) // 13 + 5 = 18 tokens
    await router.generateJson({ ...req, cacheKey: 'c' })
    expect(router.budget()).toEqual({ used: 18, limit: 25 })
    fake.script.push({ text: ok('second') }) // 18 -> 36, over the limit
    await router.generateJson(req)
    await expect(router.generateJson(req)).rejects.toMatchObject({ reason: 'budget' })
    expect((await router.generateJson({ ...req, cacheKey: 'c' })).cached).toBe(true)
    expect(fake.seen).toHaveLength(2)
  })

  it('times out a hung request', async () => {
    const { fake, router } = await setup({ timeoutMs: 150 })
    fake.script.push({ delayMs: 1000, text: ok('too slow') })
    await expect(router.generateJson(req)).rejects.toBeInstanceOf(LlmUnavailable)
  })

  it('shows local usage counts and the remaining limits OpenRouter reports', async () => {
    const { fake, router } = await setup()
    fake.script.push({
      text: ok(),
      headers: {
        'x-ratelimit-remaining-requests': '58',
        'x-ratelimit-limit-requests': '60'
      }
    })
    await router.generateJson(req)
    const p = router.status().providers[0]
    expect(p.usage).toMatchObject({ today: 1, lastMinute: 1, failedToday: 0, tokensToday: 18 })
    expect(p.limits).toMatchObject({ remainingRequests: 58, limitRequests: 60 })
  })

  describe('rate-limit and usage tracking', () => {
    it('reads Retry-After as seconds or an HTTP date, and duration headers', () => {
      expect(parseRetryAfter('30')).toBe(30)
      const now = Date.parse('2026-11-18T10:00:00Z')
      expect(parseRetryAfter('Wed, 18 Nov 2026 10:01:30 GMT', now)).toBe(90)
      expect(parseRetryAfter(null)).toBeNull()
      expect(parseDurationMs('6m0s')).toBe(360_000)
      expect(parseDurationMs('1.5s')).toBe(1500)
      expect(parseDurationMs('250ms')).toBe(250)
      expect(parseDurationMs('1h2m')).toBe(3_720_000)
    })

    it('captures when each allowance refills', () => {
      const now = 1_000_000
      expect(
        parseLimits(
          new Headers({
            'x-ratelimit-remaining-requests': '3',
            'x-ratelimit-limit-requests': '30',
            'x-ratelimit-reset-requests': '2s',
            'x-ratelimit-reset-tokens': '1m'
          }),
          now
        )
      ).toMatchObject({
        remainingRequests: 3,
        limitRequests: 30,
        resetRequestsAt: now + 2000,
        resetTokensAt: now + 60_000
      })
    })

    it('treats an overloaded 529 like a rate limit: cools down, logs why, and keeps the headers', async () => {
      const { fake, db, router } = await setup()
      fake.script.push({
        status: 529,
        headers: {
          'retry-after': '20',
          'x-ratelimit-remaining-requests': '0',
          'x-ratelimit-limit-requests': '10'
        }
      })
      await expect(router.generateJson({ ...req, feature: 'insights' })).rejects.toBeInstanceOf(
        LlmUnavailable
      )
      const p = router.status().providers[0]
      expect(p.state).toBe('cooldown')
      expect(p.limits).toMatchObject({ remainingRequests: 0, limitRequests: 10 })
      expect(router.recentEvents()[0]).toMatchObject({
        provider: 'openrouter',
        status: 529,
        retryAfterSec: 20,
        feature: 'insights'
      })
      expect(db.prepare('SELECT count(*) AS c FROM llm_events').get()).toEqual({ c: 1 })
    })

    it('counts answers reused from the cache, and they cost no tokens', async () => {
      const { fake, db, router } = await setup()
      fake.script.push({ text: ok('once') })
      const cached = { ...req, cacheKey: 'same-question' }
      await router.generateJson(cached)
      expect(router.cacheHitsToday()).toBe(0)
      expect((await router.generateJson(cached)).cached).toBe(true)
      await router.generateJson(cached)
      expect(router.cacheHitsToday()).toBe(2)
      expect(fake.seen).toHaveLength(1)
      expect(db.prepare('SELECT count(*) AS c FROM llm_usage').get()).toEqual({ c: 1 })
    })

    it('folds calls older than a few days into a daily history instead of deleting them', async () => {
      const { fake, db, router, clock } = await setup()
      fake.script.push({ text: ok('old') })
      clock.t -= 5 * 86_400_000
      await router.generateJson({ ...req, feature: 'ask' })
      clock.t += 5 * 86_400_000
      fake.script.push({ text: ok('new') })
      clock.t += 2 * 3_600_000 // past the hourly rollup gate
      await router.generateJson({ ...req, feature: 'capture' })
      const raw = db.prepare('SELECT count(*) AS c FROM llm_usage').get() as { c: number }
      expect(raw.c).toBe(1)
      const daily = db.prepare('SELECT feature, calls, tokens_in FROM llm_usage_daily').all()
      expect(daily).toEqual([{ feature: 'ask', calls: 1, tokens_in: 13 }])
      const days = router.history(7)
      expect(days).toHaveLength(7)
      expect(days.reduce((n, d) => n + d.calls, 0)).toBe(2)
    })
  })
})
