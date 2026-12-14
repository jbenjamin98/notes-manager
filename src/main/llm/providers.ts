/**
 * The one AI provider: OpenRouter, reached with the key the user's own sign-in created (see
 * openrouterOAuth.ts). A single `fetch`, no SDK, so the request and response shapes are visible here.
 * OpenRouter fronts Claude, GPT, Gemini, Llama and many more, so "which model" is a setting, not a
 * different integration.
 */

export type ProviderId = 'openrouter'
/** extract = cheap background work (tagging, reading mail); chat = the Co-Pilot and one-click actions. */
export type Tier = 'extract' | 'chat'

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** What the provider itself says is left in its current rate-limit window (when it tells us). */
export interface RateLimits {
  remainingRequests: number | null
  limitRequests: number | null
  remainingTokens: number | null
  limitTokens: number | null
  /** When the request / token allowance refills (ms since epoch), when the provider says. */
  resetRequestsAt?: number | null
  resetTokensAt?: number | null
}

export interface ProviderResult {
  text: string
  tokensIn: number | null
  tokensOut: number | null
  limits?: RateLimits | null
  model?: string
}

export interface ProviderMeta {
  id: ProviderId
  label: string
  base: string
  /** Defaults only: Settings lets people pick any OpenRouter model. */
  models: Record<Tier, string>
  /** Requests-per-minute the router keeps to (generous: OpenRouter bills per use). */
  rpm: number
  /** Where the user manages the connected key and their credit. */
  manageUrl: string
  blurb: string
}

export const PROVIDERS: Record<ProviderId, ProviderMeta> = {
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
    models: { extract: 'openai/gpt-4o-mini', chat: 'anthropic/claude-sonnet-4.5' },
    rpm: 60,
    manageUrl: 'https://openrouter.ai/settings/keys',
    blurb: 'One sign-in, hundreds of models. Usage is billed to your OpenRouter account.'
  }
}

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[]

export const DEFAULT_BASE: Record<ProviderId, string> = { openrouter: PROVIDERS.openrouter.base }

export const DEFAULT_MODELS: Record<ProviderId, Record<Tier, string>> = {
  openrouter: PROVIDERS.openrouter.models
}

/** An HTTP-level failure, with the server's own back-off hint when it gave one. */
export class LlmHttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSec: number | null = null,
    /** The provider's rate-limit headers on this failure (a 429 says exactly what ran out). */
    public limits: RateLimits | null = null
  ) {
    super(message)
  }
}

/** Retry-After is either a number of seconds or an HTTP date. */
export function parseRetryAfter(v: string | null, now = Date.now()): number | null {
  if (!v) return null
  const n = Number(v)
  if (Number.isFinite(n)) return Math.max(0, n)
  const t = Date.parse(v)
  return Number.isFinite(t) ? Math.max(0, Math.ceil((t - now) / 1000)) : null
}

/** "6m0s", "1.5s", "250ms", "1h2m" (reset headers) as milliseconds. */
export function parseDurationMs(v: string | null): number | null {
  if (!v) return null
  const plain = Number(v)
  if (Number.isFinite(plain)) return plain * 1000
  let total = 0
  let any = false
  for (const m of v.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    any = true
    const n = Number(m[1])
    total += m[2] === 'ms' ? n : m[2] === 'h' ? n * 3_600_000 : m[2] === 'm' ? n * 60_000 : n * 1000
  }
  return any ? total : null
}

const retryAfter = (res: Response): number | null => parseRetryAfter(res.headers.get('retry-after'))

async function failure(res: Response): Promise<never> {
  let detail = ''
  try {
    detail = (await res.text()).slice(0, 300)
  } catch {
    /* body unreadable */
  }
  throw new LlmHttpError(
    res.status,
    `HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
    retryAfter(res),
    parseLimits(res.headers)
  )
}

const num = (v: string | null): number | null => {
  const n = v === null ? NaN : Number(v)
  return Number.isFinite(n) ? n : null
}

/** OpenRouter (like OpenAI) may report its rate-limit window in response headers. */
export function parseLimits(h: Headers, now = Date.now()): RateLimits | null {
  const at = (name: string): number | null => {
    const d = parseDurationMs(h.get(name))
    return d === null ? null : now + d
  }
  const l: RateLimits = {
    remainingRequests: num(h.get('x-ratelimit-remaining-requests')),
    limitRequests: num(h.get('x-ratelimit-limit-requests')),
    remainingTokens: num(h.get('x-ratelimit-remaining-tokens')),
    limitTokens: num(h.get('x-ratelimit-limit-tokens')),
    resetRequestsAt: at('x-ratelimit-reset-requests'),
    resetTokensAt: at('x-ratelimit-reset-tokens')
  }
  return Object.values(l).every((v) => v === null) ? null : l
}

type Call = (
  f: typeof fetch,
  base: string,
  key: string,
  model: string,
  messages: ChatMsg[],
  signal: AbortSignal,
  maxOut?: number
) => Promise<ProviderResult>

/** OpenRouter's chat-completions endpoint (the OpenAI dialect). */
export const callOpenRouter: Call = async (f, base, key, model, messages, signal, maxOut) => {
  const res = await f(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${key}`,
      'x-title': 'Note Manager'
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      ...(maxOut ? { max_tokens: maxOut } : {})
    }),
    signal
  })
  if (!res.ok) return failure(res)
  const j = (await res.json()) as {
    choices?: { message?: { content?: string } }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number }
    model?: string
  }
  const text = j.choices?.[0]?.message?.content ?? ''
  if (!text) throw new LlmHttpError(502, 'The model returned no text')
  return {
    text,
    tokensIn: j.usage?.prompt_tokens ?? null,
    tokensOut: j.usage?.completion_tokens ?? null,
    limits: parseLimits(res.headers),
    model: j.model || model
  }
}

export const CALLERS: Record<ProviderId, Call> = { openrouter: callOpenRouter }
