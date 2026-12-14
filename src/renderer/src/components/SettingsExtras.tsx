import { useEffect, useMemo, useState } from 'react'
import ConfirmButton from './ConfirmButton'
import type { Settings } from '@shared/contract'
import { relativeTime, setAppTimezone } from '../format'
import { useGoogleConnection } from '../hooks'

/** Run the connection's suggested fix and say what happened (never a silent button). */
function useConnectionActions(): {
  run: (action: string | null) => Promise<void>
  busy: boolean
  note: { ok: boolean; text: string } | null
} {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const run = async (action: string | null): Promise<void> => {
    setBusy(true)
    setNote(null)
    try {
      if (action === 'setup') {
        document
          .querySelector('[data-testid="bridge-setup"]')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setNote({ ok: true, text: 'Follow the steps in “Your Google account” above.' })
      } else if (action === 'copy-script') {
        const r = await window.api.invoke('google:bridge-script')
        if (!r.ok) throw new Error(r.error.message)
        await navigator.clipboard.writeText(r.data.script)
        setNote({
          ok: true,
          text: 'Script copied. In Apps Script, paste it over the old code, then Deploy > Manage deployments > Edit > New version, and press Verify.'
        })
      } else if (action === 'sign-in') {
        const r = await window.api.invoke('google:open-login')
        if (!r.ok) throw new Error(r.error.message)
        setNote({
          ok: true,
          text: 'A Google sign-in window is open. Sign in there and close it; we refresh straight after.'
        })
      } else {
        setNote({ ok: true, text: 'Refreshing calendar and mail…' })
        const r = await window.api.invoke('google:refresh')
        if (!r.ok) throw new Error(r.error.message)
        setNote({ ok: r.data.ok, text: r.data.message })
      }
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  return { run, busy, note }
}

/** Everything support needs to know, with no keys or tokens. */
async function connectionDetails(): Promise<string> {
  const [c, h, b, i] = await Promise.all([
    window.api.invoke('google:connection'),
    window.api.invoke('google:health'),
    window.api.invoke('google:bridge-status'),
    window.api.invoke('app:info')
  ])
  const L = ['Note Manager connection details']
  if (i.ok) L.push(`Version: ${(i.data as { version?: string }).version ?? '?'}`)
  if (c.ok)
    L.push(
      `Source: ${c.data.source}`,
      `State: ${c.data.state} (${c.data.label})`,
      `Detail: ${c.data.detail}`,
      `Last sync: ${c.data.lastSyncAt ?? 'never'}`
    )
  if (b.ok)
    L.push(
      `Script address saved: ${b.data.url ? 'yes' : 'no'}`,
      `Script key on this computer: ${b.data.hasToken ? 'yes' : 'no'}`,
      `Script version expected: ${b.data.bundledVersion}`
    )
  if (h.ok) for (const r of h.data.rows) L.push(`${r.label}: ${r.state} - ${r.detail}`)
  return L.join('\n')
}

/** The connection, what is wrong, and one button that fixes it. */
export function ConnectionPanel(): React.JSX.Element | null {
  const conn = useGoogleConnection()
  const { run, busy, note } = useConnectionActions()
  const [copied, setCopied] = useState(false)
  if (!conn) return null
  const good = conn.state === 'ok' || conn.state === 'syncing'
  return (
    <div
      data-testid="google-connection"
      data-state={conn.state}
      className={`rounded-xl border p-3 ${good ? 'border-line bg-surface' : 'border-warn/40 bg-warn/10'}`}
    >
      <div className="flex items-start gap-2">
        <span
          aria-hidden
          className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${good ? 'bg-ok' : conn.state === 'not-set-up' ? 'bg-muted' : 'bg-warn'} ${conn.state === 'syncing' ? 'animate-pulse' : ''}`}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {conn.label}
            {conn.lastSyncAt && good && (
              <span className="font-normal text-muted"> · {relativeTime(conn.lastSyncAt)}</span>
            )}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">{conn.detail}</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {conn.action && (
          <button
            className={
              good
                ? btn
                : 'rounded-md bg-[var(--accent)] px-3 py-1.5 text-sm font-semibold text-accent-fg hover:opacity-90 disabled:opacity-50'
            }
            disabled={busy || conn.state === 'syncing'}
            onClick={() => void run(conn.action)}
          >
            {busy ? 'Working…' : conn.actionLabel}
          </button>
        )}
        {conn.action !== 'refresh' && conn.source !== 'none' && (
          <button className={btn} disabled={busy} onClick={() => void run('refresh')}>
            Refresh Now
          </button>
        )}
        <button
          className={btn}
          onClick={async () => {
            await navigator.clipboard.writeText(await connectionDetails())
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          }}
        >
          {copied ? 'Copied' : 'Copy Connection Details'}
        </button>
      </div>
      {note && (
        <p role="status" className={`mt-2 text-xs ${note.ok ? 'text-muted' : 'text-danger'}`}>
          {note.text}
        </p>
      )}
    </div>
  )
}

const btn =
  'rounded-md border border-line bg-field px-3 py-1.5 text-sm font-medium hover:bg-hover disabled:opacity-50'
/** What the private script brings in. */
export function GoogleSettings(): React.JSX.Element {
  const [cfg, setCfg] = useState<Settings['google']>({
    bridgeUrl: '',
    meetNotes: true,
    meetFullText: false,
    readMailBodies: true
  })

  useEffect(() => {
    let alive = true
    void window.api.invoke('settings:get').then((r) => alive && r.ok && setCfg(r.data.google))
    const offSettings = window.api.on('settings:changed', (s) => alive && setCfg(s.google))
    return () => {
      alive = false
      offSettings()
    }
  }, [])

  const updateCfg = async (patch: Partial<Settings['google']>): Promise<void> => {
    setCfg((c) => ({ ...c, ...patch }))
    // Only the changed fields: main merges them, so the script address can't be wiped.
    const r = await window.api.invoke('settings:update', { google: patch })
    if (r.ok) setCfg(r.data.google)
  }

  const toggle = (
    key: 'meetNotes' | 'readMailBodies' | 'meetFullText',
    label: string
  ): React.JSX.Element => (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={cfg[key]}
        onChange={(e) => void updateCfg({ [key]: e.target.checked })}
        className="h-4 w-4 accent-[var(--accent)]"
      />
      {label}
    </label>
  )

  return (
    <div className="space-y-3" data-testid="google-options">
      <div className="space-y-1.5 pt-1">
        {toggle('meetNotes', 'Bring in Google Meet notes and transcripts')}
        {toggle(
          'readMailBodies',
          'Read recent email to find actions and decisions (the text is not kept)'
        )}
        {toggle(
          'meetFullText',
          'Copy the whole Gemini notes into the meeting note (otherwise key points and a link)'
        )}
      </div>
      <p className="text-xs text-muted">
        Calendar refreshes about every 5 minutes and mail about every 20.
      </p>
    </div>
  )
}

export function TimeZoneSettings(): React.JSX.Element {
  const [tz, setTz] = useState('America/New_York')
  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf(
        'timeZone'
      )
    } catch {
      return ['America/New_York']
    }
  }, [])
  useEffect(() => {
    void window.api.invoke('settings:get').then((r) => r.ok && setTz(r.data.timezone))
  }, [])
  const save = async (z: string): Promise<void> => {
    setTz(z)
    setAppTimezone(z)
    await window.api.invoke('settings:update', { timezone: z })
  }
  const list = zones.includes(tz) ? zones : [tz, ...zones]
  return (
    <>
      <p className="mb-2 text-xs text-muted">
        Work hours, “today”, nudge times and the weekly review follow this zone, not the clock on
        this computer, so they stay right when you travel. Pick the zone your Google Calendar uses.
      </p>
      <select
        value={tz}
        onChange={(e) => void save(e.target.value)}
        aria-label="Time zone"
        className="w-full rounded-lg border border-line bg-field px-2 py-1.5 text-sm"
      >
        {list.map((z) => (
          <option key={z} value={z}>
            {z.replace(/_/g, ' ')}
          </option>
        ))}
      </select>
    </>
  )
}

export function PrivacySettings(): React.JSX.Element {
  const [cleared, setCleared] = useState(false)

  return (
    <>
      <h3 className="mt-5 mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
        Email Data on This Computer
      </h3>
      <p className="mb-2 text-xs text-muted">
        Subjects, senders and dates are kept in the app’s data folder. Email text is read only in
        memory to find actions and decisions: just those points and a short excerpt are kept. Clear
        the list if you no longer want it there; it is rebuilt at the next mail sync.
      </p>
      <ConfirmButton
        label="Clear stored email data"
        confirmLabel="Click again to remove all stored email data"
        className={btn}
        armedClassName="!border-danger/40 !bg-danger/15 !text-danger"
        onConfirm={async () => {
          const r = await window.api.invoke('mail:clear')
          setCleared(r.ok)
          setTimeout(() => setCleared(false), 3000)
        }}
      />
      {cleared && <span className="ml-2 text-xs text-ok">Cleared.</span>}
    </>
  )
}

export function SupportSettings(): React.JSX.Element {
  const [msg, setMsg] = useState<string | null>(null)
  const say = (m: string): void => {
    setMsg(m)
    setTimeout(() => setMsg(null), 5000)
  }
  return (
    <>
      <p className="mb-3 text-xs text-muted">
        Your notes are plain files in your notes folder. A backup is a single zip of that folder.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          className={btn}
          onClick={async () => {
            say('Creating the backup…')
            const r = await window.api.invoke('app:backup')
            say(!r.ok ? r.error.message : r.data ? `Saved ${r.data.path}` : '')
          }}
        >
          Back Up My Notes…
        </button>
        <button
          className={btn}
          onClick={async () => {
            const r = await window.api.invoke('app:diagnostics')
            if (!r.ok) return say(r.error.message)
            try {
              await navigator.clipboard.writeText(r.data)
              say(
                'Copied. Paste it into a message when you ask for help. It contains no note or email content.'
              )
            } catch {
              say('Could not copy.')
            }
          }}
        >
          Copy Diagnostics
        </button>
        <button className={btn} onClick={() => void window.api.invoke('app:open-logs')}>
          Open the log folder
        </button>
      </div>
      {msg && <p className="mt-2 text-xs text-muted">{msg}</p>}
    </>
  )
}
