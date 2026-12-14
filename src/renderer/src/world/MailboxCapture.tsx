import { useState } from 'react'
import DuePicker from '../components/DuePicker'
import { guessKind } from './captureKind'

/** The mailbox's slot: type or drop a thought and it is filed as a task or a note. */
export default function MailboxCapture({
  initial,
  onCapture,
  onClose,
  className = 'absolute inset-x-0 bottom-4 mx-auto w-[min(26rem,calc(100%-1.5rem))] rounded-2xl border border-white/25 bg-black/75 p-3 text-white shadow-xl backdrop-blur'
}: {
  className?: string
  initial: string
  onCapture: (text: string, as: 'task' | 'note', due: string | null) => Promise<string>
  onClose: () => void
}): React.JSX.Element {
  const [text, setText] = useState(initial)
  const [as, setAs] = useState<'task' | 'note' | null>(null) // null = follow the guess
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const [due, setDue] = useState<string | null>(null)
  const kind = as ?? guessKind(text)
  const send = async (): Promise<void> => {
    if (!text.trim() || state === 'busy') return
    setState('busy')
    try {
      setMsg(await onCapture(text.trim(), kind, kind === 'task' ? due : null))
      setState('done')
      setTimeout(onClose, 1100)
    } catch {
      setState('error')
      setMsg('Could not save that. Your text is still here.')
    }
  }
  const seg = (on: boolean): string =>
    `rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-sky-500/70 text-white' : 'text-white/70 hover:text-white'}`
  return (
    <div className={className} data-testid="mailbox-capture">
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-semibold">Drop it in the mailbox</span>
        <button aria-label="Close" className="text-white/60 hover:text-white" onClick={onClose}>
          ×
        </button>
      </div>
      <textarea
        autoFocus
        value={text}
        disabled={state === 'busy' || state === 'done'}
        onChange={(e) => {
          setText(e.target.value)
          if (state === 'error') setState('idle')
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void send()
          } else if (e.key === 'Escape') onClose()
        }}
        rows={3}
        placeholder="A thing to do, or a thought to keep…  (Enter to send, Shift+Enter for a new line)"
        data-testid="mailbox-text"
        className="w-full resize-none rounded-lg border border-white/20 bg-black/40 p-2 text-sm text-white outline-none placeholder:text-white/40 focus:border-sky-400"
      />
      {kind === 'task' && (
        <div className="mt-2 flex items-center gap-2 text-xs text-white/70">
          <span>Due</span>
          <DuePicker dark value={due} onChange={setDue} />
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div
          role="group"
          aria-label="File it as"
          className="flex rounded-full border border-white/20 p-0.5"
        >
          <button
            aria-pressed={kind === 'task'}
            className={seg(kind === 'task')}
            onClick={() => setAs('task')}
          >
            Task
          </button>
          <button
            aria-pressed={kind === 'note'}
            className={seg(kind === 'note')}
            onClick={() => setAs('note')}
          >
            Note
          </button>
        </div>
        <span
          className={`min-w-0 flex-1 truncate text-xs ${state === 'error' ? 'text-red-300' : 'text-emerald-300'}`}
        >
          {msg}
        </span>
        <button
          data-testid="mailbox-send"
          disabled={!text.trim() || state === 'busy' || state === 'done'}
          onClick={() => void send()}
          className="rounded-full bg-sky-500/80 px-3 py-1 text-xs font-semibold disabled:opacity-40"
        >
          {state === 'busy' ? 'Sending…' : 'Send'}
        </button>
      </div>
    </div>
  )
}
