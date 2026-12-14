import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3, type Group } from 'three'
import Avatar from './Avatar'
import type { AgentChat } from './chat'
import { newMotion, type Motion } from './motion'
import type { Walk } from './walk'

/** A place the agent likes to visit (the mailbox, the quest board...). */
export interface Spot {
  x: number
  z: number
  /** What is there; the scene turns arriving into a nudge. */
  poi?: string
}

const WALK = 1.4
const RUN = 3.4

const lerpAngle = (a: number, b: number, k: number): number => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * k
}

/** Stop a step short of an object, not on top of it. */
function standNear(ground: Walk, s: Spot): Spot {
  for (const a of [0, 1, -1, 2, -2, 3]) {
    const x = s.x + Math.sin(a) * 1.1
    const z = s.z + Math.cos(a) * 1.1
    if (ground.walkable(x, z)) return { ...s, x, z }
  }
  return s
}

/** Curious and purposeful: a look at each place in turn, then a stroll. */
function choose(ground: Walk, spots: Spot[], visited: Set<string>): Spot {
  const fresh = spots.filter((s) => s.poi && !visited.has(s.poi))
  if (!fresh.length && visited.size) visited.clear()
  if (fresh.length && Math.random() < 0.7) {
    const pick = fresh[Math.floor(Math.random() * fresh.length)]
    return standNear(ground, pick)
  }
  const [x, z] = ground.near(0, 0, 0.8, Math.random)
  return { x, z }
}

/**
 * The AI agent: the user's avatar, wandering and running between places. Click it to talk: the
 * camera then moves in close, with the avatar on the left, and the chat opens in a panel beside
 * it, so nothing covers its head and its arms are free to gesture.
 */
export default function Agent({
  ground,
  spots,
  home,
  chat,
  onArrive,
  follow,
  followRef,
  stay
}: {
  ground: Walk
  spots: Spot[]
  home: [number, number]
  chat: AgentChat
  onArrive?: (s: Spot) => void
  follow?: boolean
  followRef?: React.RefObject<Vector3 | null>
  /** Hold still (something else has the camera's attention). */
  stay?: boolean
}): React.JSX.Element {
  const group = useRef<Group>(null)
  const motion = useRef<Motion>(newMotion())
  const st = useRef({
    x: home[0],
    z: home[1],
    heading: 0,
    target: null as Spot | null,
    wait: 1.5,
    visited: new Set<string>(),
    run: false
  })
  const { camera, controls } = useThree()
  const spotsRef = useRef(spots)
  spotsRef.current = spots
  const busy = chat.open || chat.thinking || !!stay
  const busyRef = useRef(busy)
  busyRef.current = busy
  const talking = chat.thinking || chat.shown.length > 0
  const arriveRef = useRef(onArrive)
  arriveRef.current = onArrive
  const saved = useRef<{ pos: Vector3; target: Vector3 } | null>(null)
  const closeUp = useRef<{ pos: Vector3; target: Vector3 } | null>(null)

  // Opening the chat flies the camera in close; closing it puts the camera back.
  const opened = useRef(false)
  useEffect(() => {
    const c = controls as unknown as { target: Vector3 } | null
    if (chat.open && !opened.current && c) {
      opened.current = true
      const s = st.current
      saved.current = { pos: camera.position.clone(), target: c.target.clone() }
      const at = new Vector3(s.x, ground.y(s.x, s.z), s.z)
      const dir = new Vector3(camera.position.x - at.x, 0, camera.position.z - at.z)
      if (dir.lengthSq() < 0.01) dir.set(0, 0, 1)
      dir.normalize()
      const right = new Vector3(dir.z, 0, -dir.x)
      closeUp.current = {
        target: at
          .clone()
          .add(new Vector3(0, 1.0, 0))
          .addScaledVector(right, 1.35),
        pos: at
          .clone()
          .add(new Vector3(0, 1.45, 0))
          .addScaledVector(dir, 3.9)
          .addScaledVector(right, 0.5)
      }
    } else if (!chat.open && opened.current) {
      opened.current = false
      closeUp.current = saved.current
      saved.current = null
      window.setTimeout(() => (closeUp.current = null), 1600)
    }
  }, [chat.open, camera, controls, ground])

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const s = st.current
    const m = motion.current
    const g = group.current
    if (!g) return
    const c = controls as unknown as { target: Vector3; update: () => void } | null
    const goal = closeUp.current
    if (goal && c) {
      const k = 1 - Math.exp(-3.4 * dt)
      camera.position.lerp(goal.pos, k)
      c.target.lerp(goal.target, k)
    }
    let moving = false
    if (busyRef.current) {
      // Being talked to: stand still and face the viewer.
      const want = Math.atan2(camera.position.x - s.x, camera.position.z - s.z)
      s.heading = lerpAngle(s.heading, want, 1 - Math.exp(-5 * dt))
      m.point = Math.max(0, m.point - dt * 2)
      m.wave =
        chat.open && !chat.thinking && chat.msgs.length === 0
          ? Math.min(1, m.wave + dt * 3)
          : Math.max(0, m.wave - dt * 2)
    } else if (s.target) {
      m.wave = Math.max(0, m.wave - dt * 2)
      const dx = s.target.x - s.x
      const dz = s.target.z - s.z
      const d = Math.hypot(dx, dz)
      const want = Math.atan2(dx, dz)
      s.heading = lerpAngle(s.heading, want, 1 - Math.exp(-6 * dt))
      if (d < 0.2) {
        s.wait = 2 + Math.random() * 3
        if (s.target.poi) {
          m.point = 1
          s.visited.add(s.target.poi)
          arriveRef.current?.(s.target)
        }
        s.target = null
      } else {
        const speed = s.run ? RUN : WALK
        const step = Math.min(d, speed * dt)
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
      m.wave = Math.max(0, m.wave - dt * 2)
      if (s.wait <= 0) {
        s.target = choose(ground, spotsRef.current, s.visited)
        // A long way off: run.
        s.run = Math.hypot(s.target.x - s.x, s.target.z - s.z) > 6 && Math.random() < 0.6
      }
    }
    m.walk += ((moving ? 1 : 0) - m.walk) * (1 - Math.exp(-8 * dt))
    m.run += ((s.run && moving ? 1 : 0) - m.run) * (1 - Math.exp(-6 * dt))
    m.talking = talking
    m.expressive = chat.open ? 1 : 0
    g.position.set(s.x, ground.y(s.x, s.z), s.z)
    g.rotation.y = s.heading
    if (follow && followRef) followRef.current = new Vector3(s.x, g.position.y + 1, s.z)
  })

  return (
    <group
      ref={group}
      onClick={(e) => {
        e.stopPropagation()
        chat.setOpen(true)
        chat.setNudge(null)
      }}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    >
      <Avatar motion={motion} />
    </group>
  )
}
