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
import { labelTexture, posterTexture, zoneTexture } from './cardTexture'

const today = (): string => new Date().toISOString().slice(0, 10)
const WOOD = '#5b3a1e'
const DARK_WOOD = '#3c2613'
/** The face of the board, in board units: from just under the closed tray to above the blocked strip. */
const FACE = { w: BOARD.w + 0.3, top: 3.35, bottom: -3.2 }
const FACE_H = FACE.top - FACE.bottom
const FACE_Y = (FACE.top + FACE.bottom) / 2
/** How far the board's zero line is above the ground, in board units (it stands on two posts). */
export const BOARD_LIFT = 5
const FRONT = 0.16

function Zone({
  position,
  size,
  fill,
  stroke,
  dashed
}: {
  position: [number, number, number]
  size: [number, number]
  fill: string
  stroke: string
  dashed?: boolean
}): React.JSX.Element {
  const [w, h] = size
  const tex = useMemo(() => zoneTexture(w, h, fill, stroke, dashed), [w, h, fill, stroke, dashed])
  useEffect(() => () => tex.dispose(), [tex])
  return (
    <mesh position={position}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

/** The wooden surround: face, four rails and the two posts it stands on. */
function Frame(): React.JSX.Element {
  const rail = 0.24
  const post = BOARD_LIFT + FACE.top + 0.35
  const beams: [number, number, number, number, number, string][] = [
    [0, FACE.top + rail / 2, FACE.w + rail * 2, rail, 0.42, WOOD],
    [0, FACE.bottom - rail / 2, FACE.w + rail * 2, rail, 0.42, WOOD],
    [-(FACE.w + rail) / 2, FACE_Y, rail, FACE_H, 0.42, WOOD],
    [(FACE.w + rail) / 2, FACE_Y, rail, FACE_H, 0.42, WOOD],
    [-(FACE.w / 2 + 0.42), post / 2 - BOARD_LIFT, 0.34, post, 0.34, DARK_WOOD],
    [FACE.w / 2 + 0.42, post / 2 - BOARD_LIFT, 0.34, post, 0.34, DARK_WOOD]
  ]
  return (
    <>
      <mesh position={[0, FACE_Y, 0]}>
        <boxGeometry args={[FACE.w, FACE_H, 0.2]} />
        <meshBasicMaterial color="#241a12" toneMapped={false} />
      </mesh>
      {beams.map(([x, y, w, h, d, color], i) => (
        <mesh key={i} position={[x, y, 0.02]}>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
      ))}
    </>
  )
}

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
  onDown
}: {
  task: TaskItem
  placed: Placed
  dragging: boolean
  at: { x: number; y: number } | null
  focused: boolean
  onDown: (id: string, e: { stopPropagation: () => void }) => void
}): React.JSX.Element {
  const key = `${task.description}|${task.priority}|${task.due}|${task.status}|${task.stage}|${task.people?.[0]}`
  const tex = useMemo(() => posterTexture(task, today()), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => tex.dispose(), [tex])
  const [hover, setHover] = useState(false)
  const pos: [number, number, number] =
    dragging && at ? [at.x, at.y, 0.5] : [placed.x, placed.y, hover && focused ? 0.2 : 0.12]
  return (
    <group position={pos} scale={hover || dragging ? 1.05 : 1}>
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
    </group>
  )
}

/**
 * The quest board: a wooden board on two posts, with the tasks as cards in columns. Click it to zoom in; then drag a poster to another column (or the shelf, or the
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
  const count = (zone: Placed['zone']): number =>
    cards.filter((c) => c.zone === zone).length +
    (overflow.find((o) => o.zone === zone)?.count ?? 0)
  const colBottom = BOARD.trayLine + 0.08
  const colHeight = 1.82 - colBottom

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
        <Frame />
        <group position={[0, 0, FRONT]}>
          {/* blocked across the top, closed along the bottom */}
          <Zone
            position={[0, BOARD.shelfY + 0.1, -0.03]}
            size={[BOARD.w, 1.18]}
            fill="#3d1f1b"
            stroke="#8c4038"
          />
          <Label
            text={`Blocked · ${count('blocked')}`}
            position={[0, BOARD.shelfY + 0.56, 0.01]}
            width={1.9}
            size={50}
            color="#ffb4a6"
          />
          <Zone
            position={[0, (BOARD.trayLine + FACE.bottom) / 2, -0.03]}
            size={[BOARD.w, BOARD.trayLine - FACE.bottom - 0.14]}
            fill="#2f2418"
            stroke="#9b8660"
            dashed
          />
          <Label
            text={closed ? `Drop here to close · ${closed} closed` : 'Drop here to close'}
            position={[0, (BOARD.trayLine + FACE.bottom) / 2, 0.01]}
            width={3.2}
            size={38}
            color="#d9c79c"
          />
          {COLUMNS.map((c, i) => (
            <group key={c.zone}>
              <Zone
                position={[columnX(i), colBottom + colHeight / 2, -0.02]}
                size={[BOARD.colW, colHeight]}
                fill="#3a2c1d"
                stroke="#6d5535"
              />
              <Label
                text={`${c.label} · ${count(c.zone)}`}
                position={[columnX(i), 1.55, 0.01]}
                width={2.1}
                size={54}
              />
            </group>
          ))}
          {cards.map((p) => {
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
              width={1.8}
              size={44}
              color="#e8d5a0"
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
    </group>
  )
}
