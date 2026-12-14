import { useCallback, useEffect, useRef, useState } from 'react'

export interface Msg {
  from: 'me' | 'agent'
  text: string
}

export interface AgentChat {
  open: boolean
  setOpen: (o: boolean) => void
  msgs: Msg[]
  /** The reply being typed out. */
  shown: string
  thinking: boolean
  send: (text: string) => void
  nudge: string | null
  setNudge: (n: string | null) => void
}

/** The Co-Pilot conversation (kept outside the 3D scene so the panel is plain page UI). */
export function useAgentChat(ask: (text: string) => Promise<string>): AgentChat {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [shown, setShown] = useState('')
  const [thinking, setThinking] = useState(false)
  const [nudge, setNudge] = useState<string | null>(null)
  const typing = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (typing.current) window.clearInterval(typing.current)
    },
    []
  )
  const say = useCallback((text: string): void => {
    if (typing.current) window.clearInterval(typing.current)
    let i = 0
    typing.current = window.setInterval(() => {
      i += 2
      setShown(text.slice(0, i))
      if (i >= text.length) {
        window.clearInterval(typing.current!)
        typing.current = null
        setMsgs((m) => [...m, { from: 'agent', text }])
        setShown('')
      }
    }, 22)
  }, [])
  const send = useCallback(
    (text: string): void => {
      const t = text.trim()
      if (!t || thinking) return
      setNudge(null)
      setMsgs((m) => [...m, { from: 'me', text: t }])
      setThinking(true)
      void ask(t)
        .then((r) => say(r || 'I do not have an answer for that.'))
        .catch(() => say('I could not reach the AI just now. Check Settings → AI.'))
        .finally(() => setThinking(false))
    },
    [ask, say, thinking]
  )
  return { open, setOpen, msgs, shown, thinking, send, nudge, setNudge }
}
