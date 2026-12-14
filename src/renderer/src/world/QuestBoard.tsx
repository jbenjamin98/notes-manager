import { useEffect, useMemo, useRef, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { Vector3, type Group, type Texture } from 'three'
import type { TaskItem } from '@shared/contract'
import {
  BOARD,
  COLUMNS,
  columnX,
  placeCards,
  stageAt,
  type Placed,
  type Stage
} from './boardLayout'
import { labelTexture, posterTexture } from './cardTexture'

const today = (): string => new Date().toISOString().slice(0, 10)
const WOOD = '#6b4423'
const DARK_WOOD = '#4a2e16'
/** How far the board's centre is above the ground, in board units. */
export const BOARD_LIFT = 3.9

function Label({
  text,
  position,
  size = 44,
  color = '#f3e3b8',
  width = 2.1
}: {
  text: string
  position: [number, number, number]
  size?: number
  color?: string
  width?: number
}): React.JSX.Element {
  const tex = useMemo(() => labelTexture(text, size, color), [text, size, color])
  useEffect(() => () => tex.dispose(), [tex])
  return (
    <mesh position={position}>
      <planeGeometry args={[width, (width * 96) / 512]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

function Poster({
  task,
  placed,
  dragging,
  at,
  focused,
  tilt,
  onDown
}: {
  task: TaskItem
  placed: Placed
  dragging: boolean
  at: { x: number; y: number } | null
  focused: boolean
  tilt: number
  onDown: (id: string, e: { stopPropagation: () => void }) => void
}): React.JSX.Element {
  const key = `${task.description}|${task.priority}|${task.due}|${task.status}|${task.stage}|${task.people?.[0]}`
  const tex = useMemo(() => posterTexture(task, today()), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => tex.dispose(), [tex])
  const [hover, setHover] = useState(false)
  const pos: [number, number, number] =
    dragging && at ? [at.x, at.y, 0.5] : [placed.x, placed.y, hover && focused ? 0.2 : 0.12]
  return (
    <group
      position={pos}
      rotation={[0, 0, dragging ? 0 : tilt]}
      scale={hover || dragging ? 1.06 : 1}
    >
      <mesh
        onPointerDown={(e) => onDown(task.id, e)}
        onPointerOver={(e) => {
          e.stopPropagation()
          setHover(true)
          document.body.style.cursor = focused ? 'grab' : 'pointer'
        }}
        onPointerOut={() => {
          setHover(false)
          document.body.style.cursor = ''
        }}
      >
        <planeGeometry args={[BOARD.card.w, BOARD.card.h]} />
        <meshBasicMaterial map={tex as Texture} transparent toneMapped={false} />
      </mesh>
      {/* the pin */}
      <mesh position={[BOARD.card.w / 2 - 0.12, BOARD.card.h / 2 - 0.07, 0.03]}>
        <sphereGeometry args={[0.045, 10, 10]} />
        <meshStandardMaterial color="#c0392b" />
      </mesh>
    </group>
  )
}

/**
 * The quest board: a wooden notice board on two posts, with the tasks pinned up as illustrated
 * quest posters. Click it to zoom in; then drag a poster to another column (or the shelf, or the
 * chest) to change its stage, or click one to open it.
 */
export default function QuestBoard({
  tasks,
  position,
  turn,
  scale,
  focused,
  onFocus,
  onMove,
  onOpen
}: {
  tasks: TaskItem[]
  position: [number, number, number]
  turn: number
  scale: number
  focused: boolean
  onFocus: () => void
  onMove: (id: string, stage: Stage) => void
  onOpen: (id: string) => void
}): React.JSX.Element {
  const { controls } = useThree()
  const inner = useRef<Group>(null)
  const { cards, overflow, closed } = useMemo(() => placeCards(tasks), [tasks])
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; moved: boolean } | null>(
    null
  )
  const start = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const c = controls as unknown as { enabled: boolean } | null
    if (c) c.enabled = !drag
  }, [drag, controls])
  useEffect(() => {
    if (!drag) return
    const cancel = (): void => setDrag(null)
    window.addEventListener('pointercancel', cancel)
    return () => window.removeEventListener('pointercancel', cancel)
  }, [drag])

  const toBoard = (p: Vector3): { x: number; y: number } => {
    const l = inner.current!.worldToLocal(p.clone())
    return { x: l.x, y: l.y }
  }
  const { w, h } = BOARD

  return (
    <group position={position} rotation={[0, turn, 0]} scale={scale}>
      <group
        ref={inner}
        position={[0, BOARD_LIFT, 0]}
        onClick={(e) => {
          if (!focused) {
            e.stopPropagation()
            onFocus()
          }
        }}
        onPointerOver={() => {
          if (!focused) document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          if (!focused) document.body.style.cursor = ''
        }}
      >
        {/* the wooden board and its frame */}
        <mesh position={[0, 0, -0.08]}>
          <boxGeometry args={[w + 0.5, h + 0.5, 0.16]} />
          <meshStandardMaterial color={WOOD} roughness={0.85} />
        </mesh>
        {(
          [
            [0, h / 2 + 0.28, w + 0.7, 0.24],
            [0, -h / 2 - 0.28, w + 0.7, 0.24],
            [-w / 2 - 0.28, 0, 0.24, h + 0.8],
            [w / 2 + 0.28, 0, 0.24, h + 0.8]
          ] as const
        ).map(([x, y, bw, bh], i) => (
          <mesh key={i} position={[x, y, 0.02]}>
            <boxGeometry args={[bw, bh, 0.3]} />
            <meshStandardMaterial color={DARK_WOOD} roughness={0.8} />
          </mesh>
        ))}
        {/* a little roof */}
        <mesh position={[0, h / 2 + 0.62, 0.1]} rotation={[0.35, 0, 0]}>
          <boxGeometry args={[w + 1.2, 0.14, 1.1]} />
          <meshStandardMaterial color="#7b2d26" roughness={0.7} />
        </mesh>
        {/* posts down to the ground */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * (w / 2 + 0.28), -BOARD_LIFT / 2 - 0.1, 0]}>
            <boxGeometry args={[0.26, BOARD_LIFT + 0.4, 0.26]} />
            <meshStandardMaterial color={DARK_WOOD} roughness={0.85} />
          </mesh>
        ))}
        {/* a shelf for blocked quests, and a chest for closed ones */}
        <mesh position={[0, BOARD.shelfY - 0.3, 0.1]}>
          <boxGeometry args={[w - 0.4, 0.07, 0.3]} />
          <meshStandardMaterial color={DARK_WOOD} roughness={0.8} />
        </mesh>
        <Label
          text="Blocked"
          position={[-w / 2 + 0.75, BOARD.shelfY + 0.46, 0.1]}
          width={1.3}
          size={40}
          color="#ffb0a0"
        />
        <mesh position={[0, BOARD.trayLine - 0.2, 0.25]}>
          <boxGeometry args={[w - 0.8, 0.4, 0.5]} />
          <meshStandardMaterial color="#5a3818" roughness={0.75} />
        </mesh>
        <Label
          text={closed ? `Closed chest · ${closed}` : 'Closed chest'}
          position={[0, BOARD.trayLine - 0.2, 0.52]}
          width={2.6}
          size={40}
          color="#e8d5a0"
        />
        {COLUMNS.map((c, i) => (
          <group key={c.zone}>
            <Label text={c.label} position={[columnX(i), BOARD.colTop + 0.55, 0.06]} />
            <mesh position={[columnX(i), BOARD.colTop - 1.7, 0.01]}>
              <planeGeometry args={[BOARD.colW, 4.5]} />
              <meshBasicMaterial color="#2a1608" transparent opacity={0.25} depthWrite={false} />
            </mesh>
          </group>
        ))}
        {cards.map((p, i) => {
          const t = byId.get(p.id)
          if (!t) return null
          return (
            <Poster
              key={p.id}
              task={t}
              placed={p}
              dragging={drag?.id === p.id}
              at={drag?.id === p.id ? drag : null}
              focused={focused}
              tilt={((i * 37) % 11) * 0.0045 - 0.025}
              onDown={(id, e) => {
                if (!focused) return // the first click only zooms in
                e.stopPropagation()
                const ev = e as unknown as { point: Vector3 }
                start.current = toBoard(ev.point)
                setDrag({ id, ...start.current, moved: false })
              }}
            />
          )
        })}
        {overflow.map((o) => (
          <Label
            key={o.zone}
            text={`+${o.count} more`}
            position={[o.x, o.y, 0.12]}
            width={1.4}
            size={36}
            color="#3b2610"
          />
        ))}
        {drag && (
          // While a poster is held, a big invisible plane in front catches the pointer.
          <mesh
            position={[0, 0, 0.3]}
            onPointerMove={(e) => {
              const b = toBoard(e.point)
              const s = start.current
              setDrag((d) =>
                d
                  ? {
                      ...d,
                      ...b,
                      moved: d.moved || (!!s && Math.hypot(b.x - s.x, b.y - s.y) > 0.12)
                    }
                  : d
              )
            }}
            onPointerUp={(e) => {
              const b = toBoard(e.point)
              const d = drag
              setDrag(null)
              if (!d.moved) return onOpen(d.id)
              const stage = stageAt(b.x, b.y)
              const t = byId.get(d.id)
              if (stage && t) onMove(d.id, stage)
            }}
          >
            <planeGeometry args={[40, 30]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
      </group>
    </group>
  )
}
