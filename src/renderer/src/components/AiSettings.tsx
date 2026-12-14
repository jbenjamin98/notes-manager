import { useCallback, useEffect, useState } from 'react'
import type { LlmStatus } from '@shared/contract'
import { aiHealth, featureLabel, untilText } from '@shared/aiHealth'
import { relativeTime } from '../format'
import { useNow } from '../hooks'

type P = LlmStatus['providers'][number]

const btn =
  'rounded-md border border-line bg-field px-3 py-1.5 text-sm font-medium hover:bg-hover disabled:opacity-50'
const small =
  'rounded-md border border-line bg-field px-2 py-1 text-xs font-medium hover:bg-hover disabled:opacity-40'

const STATE_TEXT: Record<P['state'], string> = {
  ready: 'Connected',
  cooldown: 'Cooling down. It resumes by itself.',
  'auth-failed': 'Sign-in rejected. Connect again.',
  'no-key': 'Not connected'
}

const n = (v: number): string => v.toLocaleString()

function Usage({ p }: { p: P }): React.JSX.Element {
  const now = useNow(15_000)
  const l = p.limits
  return (
    <div className="mt-2 rounded-lg bg-surface px-3 py-2 text-xs text-muted">
      <p>
        <span className="text-fg">Used by this app today:</span> {n(p.usage.today)} request
        {p.usage.today === 1 ? '' : 's'}
        {p.usage.failedToday > 0 && ` (${p.usage.failedToday} failed)`}
        {p.usage.tokensToday > 0 && `, about ${n(p.usage.tokensToday)} tokens`}
      </p>
      {l ? (
        <p>
          <span className="text-fg">{p.label} reports:</span>{' '}
          {l.remainingRequests !== null &&
            `${n(l.remainingRequests)}${l.limitRequests !== null ? ` of ${n(l.limitRequests)}` : ''} requests left`}
          {l.remainingRequests !== null && l.remainingTokens !== null && ', '}
          {l.remainingTokens !== null &&
            `${n(l.remainingTokens)}${l.limitTokens !== null ? ` of ${n(l.limitTokens)}` : ''} tokens left`}{' '}
          in its current window ({relativeTime(new Date(l.seenAt).toISOString())}).
          {(() => {
            const at = [l.resetRequestsAt, l.resetTokensAt]
              .filter((t): t is number => typeof t === 'number' && t > now)
              .sort((a, b) => a - b)[0]
            return at ? ` Refills in about ${untilText(at, now)}.` : ''
          })()}
        </p>
      ) : (
        <p>
          {p.hasKey
            ? 'Remaining limits appear here after the first request. Your credit balance is on openrouter.ai.'
            : 'Connect OpenRouter to start.'}
        </p>
      )}
    </div>
  )
}

/** Pick any OpenRouter model for the Co-Pilot and for quick background parsing. */
function Models({ p, onChange }: { p: P; onChange: (s: LlmStatus) => void }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [extract, setExtract] = useState(p.models.extract)
  const [chat, setChat] = useState(p.models.chat)
  const [list, setList] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    if (open && list.length === 0)
      void window.api.invoke('llm:models').then((r) => r.ok && setList(r.data))
  }, [open, list.length])
  const save = async (reset: boolean): Promise<void> => {
    const r = await window.api.invoke('llm:configure', {
      models: reset ? { extract: '', chat: '' } : { extract, chat }
    })
    if (r.ok) {
      onChange(r.data)
      const me = r.data.providers.find((x) => x.id === p.id)
      if (me) {
        setExtract(me.models.extract)
        setChat(me.models.chat)
      }
    }
  }
  return (
    <div className="mt-2 text-xs">
      <button className="text-muted underline" onClick={() => setOpen((v) => !v)}>
        {open ? 'Hide models' : `Model: ${p.models.chat}${p.modelsCustom ? ' (custom)' : ''}`}
      </button>
      {open && (
        <div className="mt-1.5 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5">
          <datalist id="or-models">
            {list.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </datalist>
          <label htmlFor="or-chat">Co-Pilot and actions</label>
          <input
            id="or-chat"
            list="or-models"
            value={chat}
            onChange={(e) => setChat(e.target.value)}
            className="rounded-md border border-line bg-field px-2 py-1"
          />
          <label htmlFor="or-ext">Background parsing</label>
          <input
            id="or-ext"
            list="or-models"
            value={extract}
            onChange={(e) => setExtract(e.target.value)}
            className="rounded-md border border-line bg-field px-2 py-1"
          />
          <span />
          <span className="flex gap-2">
            <button className={small} onClick={() => void save(false)}>
              Save models
            </button>
            <button className={small} onClick={() => void save(true)}>
              Use defaults
            </button>
          </span>
          <span />
          <p className="text-muted">
            Any model id from openrouter.ai/models works. Use a strong model for the Co-Pilot and a
            cheap, fast one for background parsing.
          </p>
        </div>
      )}
    </div>
  )
}

function Connection({
  p,
  canStore,
  onChange
}: {
  p: P
  canStore: boolean
  onChange: (s: LlmStatus) => void
}): React.JSX.Element {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const connect = async (): Promise<void> => {
    setBusy(true)
    setMsg({ ok: true, text: 'Finish signing in to OpenRouter in your browser…' })
    const r = await window.api.invoke('llm:connect')
    setBusy(false)
    if (!r.ok) return setMsg({ ok: false, text: r.error.message })
    setMsg({ ok: true, text: 'Connected.' })
    onChange(r.data)
  }
  const disconnect = async (): Promise<void> => {
    const r = await window.api.invoke('llm:disconnect')
    if (r.ok) {
      setMsg(null)
      onChange(r.data)
    }
  }
  const test = async (): Promise<void> => {
    setBusy(true)
    setMsg({ ok: true, text: 'Testing…' })
    const r = await window.api.invoke('llm:test')
    setBusy(false)
    setMsg(r.ok ? { ok: r.data.ok, text: r.data.message } : { ok: false, text: r.error.message })
    const s = await window.api.invoke('llm:status')
    if (s.ok) onChange(s.data)
  }

  return (
    <div className="rounded-xl border border-line p-3" data-testid={`provider-${p.id}`}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.label}</span>
        <span
          className={`text-xs ${p.state === 'ready' ? 'text-ok' : p.state === 'auth-failed' ? 'text-danger' : 'text-muted'}`}
        >
          {STATE_TEXT[p.state]}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-muted">
        {p.blurb}{' '}
        <button
          className="underline"
          onClick={() => void window.api.invoke('app:open-external', { url: p.manageUrl })}
        >
          Manage key and credit
        </button>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {p.hasKey ? (
          <>
            <button className={btn} disabled={busy} onClick={() => void test()}>
              Test
            </button>
            <button className={btn} disabled={busy} onClick={() => void connect()}>
              Reconnect
            </button>
            <button className={btn} disabled={busy} onClick={() => void disconnect()}>
              Disconnect
            </button>
          </>
        ) : (
          <button
            className={`${btn} border-transparent bg-accent text-white hover:bg-accent`}
            disabled={busy || !canStore}
            data-testid="connect-openrouter"
            onClick={() => void connect()}
          >
            Connect OpenRouter
          </button>
        )}
        {busy && !p.hasKey && (
          <button className={btn} onClick={() => void window.api.invoke('llm:cancel-connect')}>
            Cancel
          </button>
        )}
      </div>
      {msg && <p className={`mt-1 text-xs ${msg.ok ? 'text-muted' : 'text-danger'}`}>{msg.text}</p>}
      {p.lastError && p.state !== 'ready' && (
        <p className="mt-1 text-xs text-muted">Last problem: {p.lastError}</p>
      )}
      {p.hasKey && <Usage p={p} />}
      <Models key={p.models.chat + p.models.extract} p={p} onChange={onChange} />
    </div>
  )
}

/** The last 7 days of tokens as small bars, plus the latest times a provider told us to slow down. */
function History({ status }: { status: LlmStatus }): React.JSX.Element | null {
  const days = status.history
  const max = Math.max(1, ...days.map((d) => d.tokens))
  const any = days.some((d) => d.calls > 0)
  if (!any && status.events.length === 0) return null
  return (
    <div className="mt-3" data-testid="ai-history">
      {any && (
        <>
          <p className="mb-1 text-xs font-medium text-fg">Last 7 days</p>
          <ul className="flex h-14 items-end gap-1" aria-label="Tokens used per day">
            {days.map((d) => (
              <li
                key={d.day}
                className="flex h-full flex-1 flex-col items-center justify-end gap-0.5"
                title={`${d.day}: ${d.tokens.toLocaleString()} tokens, ${d.calls} call${d.calls === 1 ? '' : 's'}${d.fails ? `, ${d.fails} failed` : ''}`}
              >
                <span
                  className={`w-full rounded-sm ${d.fails > 0 ? 'bg-warn' : 'bg-accent'}`}
                  style={{
                    height: `${Math.max(d.calls > 0 ? 4 : 1, Math.round((d.tokens / max) * 100))}%`,
                    opacity: d.calls > 0 ? 1 : 0.25
                  }}
                />
                <span className="text-xs text-muted">
                  {new Date(d.day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'narrow' })}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {status.events.length > 0 && (
        <div className="mt-2">
          <p className="mb-1 text-xs font-medium text-fg">Recently held back</p>
          <ul className="space-y-0.5 text-xs text-muted">
            {status.events.slice(0, 5).map((e, i) => (
              <li key={i}>
                {relativeTime(new Date(e.ts).toISOString())}:{' '}
                {status.providers.find((p) => p.id === e.provider)?.label ?? e.provider}{' '}
                {e.status === 429 ? 'rate-limited' : 'was overloaded'} (HTTP {e.status})
                {e.retryAfterSec
                  ? `, paused ${untilText(e.ts + e.retryAfterSec * 1000, e.ts)}`
                  : ''}
                {e.feature ? ` · ${featureLabel(e.feature)}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export default function AiSettings(): React.JSX.Element {
  const [status, setStatus] = useState<LlmStatus | null>(null)
  const now = useNow(15_000)
  const health = aiHealth(status, now)
  const [llm, setLlm] = useState<{
    enabled: boolean
    models: Record<string, Record<string, string>>
    dailyTokenBudget?: number
  } | null>(null)

  const load = useCallback(() => {
    void window.api.invoke('llm:status').then((r) => r.ok && setStatus(r.data))
  }, [])
  useEffect(() => {
    load()
    void window.api.invoke('settings:get').then((r) => r.ok && setLlm(r.data.llm))
    // Main pushes a change whenever a call is made or a provider is held back; a slow tick keeps
    // countdowns honest.
    const off = window.api.on('llm:changed', load)
    const t = setInterval(load, 60_000)
    return () => {
      off()
      clearInterval(t)
    }
  }, [load])

  const setBudget = async (n: number): Promise<void> => {
    if (!llm) return
    const next = { ...llm, dailyTokenBudget: Math.max(0, n) }
    setLlm(next)
    await window.api.invoke('settings:update', { llm: next as never })
    load()
  }

  const toggle = async (enabled: boolean): Promise<void> => {
    if (!llm) return
    const next = { ...llm, enabled }
    setLlm(next)
    await window.api.invoke('settings:update', { llm: next })
    load()
  }

  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={llm?.enabled ?? true}
          onChange={(e) => void toggle(e.target.checked)}
          className="h-4 w-4 accent-[var(--accent)]"
        />
        Turn on the Co-Pilot
      </label>
      <p className="mt-1 text-xs text-muted">
        Sign in with <strong>OpenRouter</strong> to use Claude, GPT, Gemini, Llama and hundreds of
        other models through one account. Without it the app still searches your notes and parses
        tasks on this computer.
      </p>
      {status && llm?.enabled !== false && (
        <>
          <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            Daily budget
            <input
              type="number"
              min={0}
              step={10000}
              value={llm?.dailyTokenBudget ?? 0}
              onChange={(e) => void setBudget(Number(e.target.value) || 0)}
              aria-label="Daily token budget"
              className="w-28 rounded-lg border border-line bg-field px-2 py-1 text-sm"
            />
            tokens
            <span className="text-xs text-muted">
              Optional safety cap (0 = no limit, the default). {status.budget.used.toLocaleString()}{' '}
              used today. If you set one and reach it, the Co-Pilot works on your computer until
              tomorrow.
            </span>
          </label>
          {!health.hidden && (
            <div
              data-testid="ai-health"
              data-tone={health.tone}
              className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                health.tone === 'bad'
                  ? 'border-danger/30 bg-danger/10 text-danger'
                  : health.tone === 'warn'
                    ? 'border-warn/30 bg-warn/10 text-warn'
                    : 'border-line bg-surface text-muted'
              }`}
            >
              <p className="font-medium text-fg">{health.label}</p>
              <p>{health.detail}</p>
              {status.budget.limit > 0 && (
                <div
                  role="progressbar"
                  aria-label="Share of today's AI budget used"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(health.budgetShare * 100)}
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-hover"
                >
                  <div
                    className={`h-full rounded-full ${health.tone === 'bad' ? 'bg-danger' : health.tone === 'warn' ? 'bg-warn' : 'bg-accent'}`}
                    style={{ width: `${Math.round(health.budgetShare * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}
          {status.usage.length > 0 && (
            <div className="mt-2 text-xs text-muted" data-testid="ai-usage">
              Today:{' '}
              {status.usage
                .map((u) => `${featureLabel(u.feature)} ${u.tokens.toLocaleString()}`)
                .join(' · ')}
            </div>
          )}
          {status.cacheHits > 0 && (
            <p className="mt-1 text-xs text-muted" data-testid="ai-cache-hits">
              {status.cacheHits} answer{status.cacheHits === 1 ? ' was' : 's were'} reused today, at
              no cost.
            </p>
          )}
          <History status={status} />
          {!status.canStoreKeys && (
            <p className="mt-2 text-xs text-danger">
              This computer cannot encrypt secrets, so the sign-in cannot be saved.
            </p>
          )}
          <div className="mt-3 space-y-3">
            {status.providers.map((p) => (
              <Connection key={p.id} p={p} canStore={status.canStoreKeys} onChange={setStatus} />
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">
            The key OpenRouter creates for this app is encrypted for your Windows account on this
            computer and never shown. Revoke it any time on openrouter.ai. Requests are billed to
            your OpenRouter credit.
          </p>
        </>
      )}
      <div className="mt-3 rounded-lg border border-line bg-surface p-3 text-xs text-muted">
        <p className="mb-1 font-semibold text-fg">What leaves this computer</p>
        <ul className="list-disc space-y-0.5 pl-4">
          <li>
            Only what you type to the Co-Pilot, plus short snippets of your own notes when you ask a
            question, sent to the model that answers through OpenRouter.
          </li>
          <li>
            There are no content filters: what you ask about, and the notes it matches, are sent as
            they are.
          </li>
          <li>
            OpenRouter passes requests to the model maker you choose; check their data policy.
          </li>
        </ul>
      </div>
    </>
  )
}
