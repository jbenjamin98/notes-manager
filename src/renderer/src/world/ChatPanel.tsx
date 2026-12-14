import { useEffect, useRef, useState } from 'react'
import type { AgentChat } from './chat'

/** The Co-Pilot's conversation, docked at the side so the avatar beside it stays in full view. */
export function ChatPanel({ chat }: { chat: AgentChat }): React.JSX.Element {
  const [v, setV] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [chat.msgs, chat.shown, chat.thinking])
  return (
    <aside
      className="absolute top-16 right-4 bottom-20 flex w-[min(22rem,40vw)] flex-col rounded-2xl border border-white/20 bg-black/70 p-3 text-sm text-white shadow-xl backdrop-blur"
      data-testid="agent-chat"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">Co-Pilot</span>
        <button
          aria-label="Close chat"
          className="text-white/60 hover:text-white"
          onClick={() => chat.setOpen(false)}
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {chat.msgs.length === 0 && !chat.shown && !chat.thinking && (
          <p className="text-white/60">Hi! Ask me about your notes, tasks or what needs you.</p>
        )}
        {chat.msgs.map((m, i) => (
          <p
            key={i}
            className={m.from === 'me' ? 'text-right text-sky-200' : 'whitespace-pre-wrap'}
          >
            {m.text}
          </p>
        ))}
        {chat.shown && <p className="whitespace-pre-wrap">{chat.shown}</p>}
        {chat.thinking && <p className="text-white/60">…</p>}
        <div ref={end} />
      </div>
      <form
        className="mt-2 flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          chat.send(v)
          setV('')
        }}
      >
        <input
          autoFocus
          aria-label="Message the Co-Pilot"
          value={v}
          onChange={(e) => setV(e.target.value)}
          placeholder="Say something…"
          className="min-w-0 flex-1 rounded-lg border border-white/20 bg-white/10 px-2 py-1.5 text-white outline-none placeholder:text-white/40"
        />
        <button
          disabled={chat.thinking || !v.trim()}
          className="rounded-lg bg-sky-500 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </aside>
  )
}

/** A short speech bubble at the bottom of the screen (never over the character). */
export function Nudge({
  text,
  onTalk,
  onClose
}: {
  text: string
  onTalk: () => void
  onClose: () => void
}): React.JSX.Element {
  return (
    <div className="absolute inset-x-0 bottom-20 mx-auto w-[min(24rem,calc(100%-2rem))] rounded-xl border border-white/20 bg-black/75 px-3 py-2 text-xs text-white shadow-lg backdrop-blur">
      <button
        aria-label="Dismiss"
        className="float-right ml-2 text-white/60 hover:text-white"
        onClick={onClose}
      >
        ✕
      </button>
      {text}
      <button
        className="mt-1 block text-[11px] font-semibold text-sky-300 hover:underline"
        onClick={onTalk}
      >
        Talk
      </button>
    </div>
  )
}
