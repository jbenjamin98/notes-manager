import { useEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { Vector3, type Group } from 'three'
import Avatar, { HEIGHT, type Motion } from './Avatar'
import type { Ground } from './ground'
import type { WorldItem } from './types'

export interface Spot {
  x: number
  z: number
  item?: WorldItem
}

interface Msg {
  from: 'me' | 'agent'
  text: string
}

const SPEED = 1.25

/** Walks to a spot, then waits; the brain below decides where next. */
function useWanderer(
  ground: Ground,
  spots: Spot[],
  home: [number, number],
  busy: boolean,
  onVisit: (s: Spot) => void
): { group: React.RefObject<Group | null>; motion: React.RefObject<Motion> } {
  const group = useRef<Group>(null)
  const motion = useRef<Motion>({ walk: 0, talking: false, point: 0, t: 0 })
  const st = useRef({
    x: home[0],
    z: home[1],
    heading: 0,
    target: null as Spot | null,
    wait: 1.5,
    visited: new Set<string>()
  })
  const { camera } = useThree()
  const spotsRef = useRef(spots)
  spotsRef.current = spots
  const busyRef = useRef(busy)
  busyRef.current = busy

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const s = st.current
    const m = motion.current
    const g = group.current
    if (!g) return
    let moving = false
    if (busyRef.current) {
      // Being talked to: stand still and face the viewer.
      const want = Math.atan2(camera.position.x - s.x, camera.position.z - s.z)
      s.heading = lerpAngle(s.heading, want, 1 - Math.exp(-5 * dt))
      m.point = Math.max(0, m.point - dt * 2)
    } else if (s.target) {
      const dx = s.target.x - s.x
      const dz = s.target.z - s.z
      const d = Math.hypot(dx, dz)
      const want = Math.atan2(dx, dz)
      s.heading = lerpAngle(s.heading, want, 1 - Math.exp(-6 * dt))
      if (d < 0.15) {
        s.wait = 2 + Math.random() * 3
        if (s.target.item) {
          m.point = 1
          s.visited.add(s.target.item.id)
          onVisit(s.target)
        }
        s.target = null
      } else {
        const step = Math.min(d, SPEED * dt)
        const nx = s.x + (dx / d) * step
        const nz = s.z + (dz / d) * step
        if (ground.walkable(nx, nz)) {
          s.x = nx
          s.z = nz
          moving = true
        } else s.target = null // walked into the edge: think again
      }
    } else {
      s.wait -= dt
      m.point = Math.max(0, m.point - dt * 0.6)
      if (s.wait <= 0) s.target = choose(ground, spotsRef.current, s.visited, home)
    }
    m.walk += ((moving ? 1 : 0) - m.walk) * (1 - Math.exp(-8 * dt))
    g.position.set(s.x, ground.y(s.x, s.z), s.z)
    g.rotation.y = s.heading
  })
  return { group, motion }
}

const lerpAngle = (a: number, b: number, k: number): number => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * k
}

/** Curious and purposeful: urgent things first, then a look at the rest, then a stroll. */
function choose(ground: Ground, spots: Spot[], visited: Set<string>, home: [number, number]): Spot {
  const fresh = spots.filter((s) => s.item && !visited.has(s.item.id))
  const urgent = fresh.filter((s) => s.item!.urgent)
  const r = Math.random()
  const pick =
    urgent.length && r < 0.7
      ? urgent[Math.floor(Math.random() * urgent.length)]
      : fresh.length && r < 0.85
        ? fresh[Math.floor(Math.random() * fresh.length)]
        : null
  if (!pick && visited.size > 0 && Math.random() < 0.5) visited.clear() // start a new round
  if (pick) return standNear(ground, pick)
  const [x, z] = r < 0.93 ? ground.near(0, 0, 0.7, Math.random) : home
  return { x, z }
}

/** Stop a step short of an object, not on top of it. */
function standNear(ground: Ground, s: Spot): Spot {
  for (const a of [0, 1, -1, 2, -2, 3]) {
    const x = s.x + Math.sin(a) * 0.9
    const z = s.z + Math.cos(a) * 0.9
    if (ground.walkable(x, z)) return { ...s, x, z }
  }
  return s
}

/** The AI agent: the user's avatar wandering the island. Click to talk. */
export default function Agent({
  ground,
  spots,
  home,
  ask,
  openSignal,
  onUrgent,
  follow,
  followRef
}: {
  ground: Ground
  spots: Spot[]
  home: [number, number]
  ask: (text: string) => Promise<string>
  /** Changes whenever something else asks the agent to open its chat. */
  openSignal: number
  onUrgent: (s: Spot) => string | null
  /** Keep the camera on the agent. */
  follow: boolean
  followRef: React.RefObject<Vector3 | null>
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [shown, setShown] = useState('') // the reply being typed out
  const [thinking, setThinking] = useState(false)
  const [nudge, setNudge] = useState<string | null>(null)
  const lastNudge = useRef(0)
  const busy = open || thinking
  const { group, motion } = useWanderer(ground, spots, home, busy, (s) => {
    const text = onUrgent(s)
    if (text && !open && Date.now() - lastNudge.current > 90_000) {
      lastNudge.current = Date.now()
      setNudge(text)
    }
  })
  const talking = thinking || shown.length > 0
  useFrame(() => {
    motion.current.talking = talking
    const g = group.current
    if (follow && g) followRef.current = new Vector3(g.position.x, g.position.y + 1, g.position.z)
  })

  // Opening the chat from the toolbar: adjust state while rendering, not in an effect.
  const [seenSignal, setSeenSignal] = useState(openSignal)
  if (openSignal !== seenSignal) {
    setSeenSignal(openSignal)
    setOpen(true)
  }

  // Type the newest reply out letter by letter, with the mouth (head) moving while it does.
  const typing = useRef<number | null>(null)
  const say = (text: string): void => {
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
  }
  useEffect(
    () => () => {
      if (typing.current) window.clearInterval(typing.current)
    },
    []
  )

  const send = (text: string): void => {
    const t = text.trim()
    if (!t || thinking) return
    setNudge(null)
    setMsgs((m) => [...m, { from: 'me', text: t }])
    setThinking(true)
    void ask(t)
      .then((r) => say(r || 'I do not have an answer for that.'))
      .catch(() => say('I could not reach the AI just now. Check Settings → AI.'))
      .finally(() => setThinking(false))
  }

  return (
    <group
      ref={group}
      onClick={(e) => {
        e.stopPropagation()
        setOpen(true)
        setNudge(null)
      }}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    >
      <Avatar motion={motion} />
      <Html position={[0, HEIGHT + 0.35, 0]} center zIndexRange={[20, 0]}>
        {open ? (
          <Chat
            msgs={msgs}
            shown={shown}
            thinking={thinking}
            onSend={send}
            onClose={() => setOpen(false)}
          />
        ) : nudge ? (
          <div className="w-56 rounded-xl border border-white/20 bg-black/70 px-3 py-2 text-xs text-white shadow-lg backdrop-blur">
            <button
              aria-label="Dismiss"
              className="float-right ml-2 text-white/60 hover:text-white"
              onClick={() => setNudge(null)}
            >
              ✕
            </button>
            {nudge}
            <button
              className="mt-1 block text-[11px] font-semibold text-sky-300 hover:underline"
              onClick={() => {
                setNudge(null)
                setOpen(true)
              }}
            >
              Talk
            </button>
          </div>
        ) : null}
      </Html>
    </group>
  )
}

function Chat({
  msgs,
  shown,
  thinking,
  onSend,
  onClose
}: {
  msgs: Msg[]
  shown: string
  thinking: boolean
  onSend: (t: string) => void
  onClose: () => void
}): React.JSX.Element {
  const [v, setV] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [msgs, shown, thinking])
  return (
    <div
      className="w-72 rounded-2xl border border-white/20 bg-black/75 p-2 text-xs text-white shadow-xl backdrop-blur"
      data-testid="agent-chat"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="font-semibold">Co-Pilot</span>
        <button
          aria-label="Close chat"
          className="text-white/60 hover:text-white"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
        {msgs.length === 0 && !shown && !thinking && (
          <p className="text-white/60">Ask me about your notes, tasks or what needs you.</p>
        )}
        {msgs.slice(-6).map((m, i) => (
          <p
            key={i}
            className={m.from === 'me' ? 'text-right text-sky-200' : 'whitespace-pre-wrap'}
          >
            {m.text}
          </p>
        ))}
        {shown && <p className="whitespace-pre-wrap">{shown}</p>}
        {thinking && <p className="text-white/60">…</p>}
        <div ref={end} />
      </div>
      <form
        className="mt-1.5 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault()
          onSend(v)
          setV('')
        }}
      >
        <input
          autoFocus
          aria-label="Message the Co-Pilot"
          value={v}
          onChange={(e) => setV(e.target.value)}
          placeholder="Say something…"
          className="min-w-0 flex-1 rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-white outline-none placeholder:text-white/40"
        />
        <button
          disabled={thinking || !v.trim()}
          className="rounded-lg bg-sky-500 px-2 py-1 font-semibold text-white disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  )
}
