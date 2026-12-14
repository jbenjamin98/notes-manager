import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, OrbitControls, PerformanceMonitor, Stars } from '@react-three/drei'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { Vector3, type Group, type Texture } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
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
import { cardTexture, labelTexture } from './cardTexture'
import type { Quality } from './types'

const today = (): string => new Date().toISOString().slice(0, 10)
const BOARD_Y = 3.9 // the panel's centre above the floor

/** Camera spots: the whole cart, or close to the glass. */
const VIEWS = {
  overview: { pos: new Vector3(0, 5.2, 14.5), target: new Vector3(0, 3.5, 0) },
  board: { pos: new Vector3(0, 4.1, 7.4), target: new Vector3(0, 3.7, 0) }
}

function Label({
  text,
  position,
  size = 44,
  color,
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

/** The cart: a glass panel in a steel frame, on four wheels. */
function Cart(): React.JSX.Element {
  const { w, h } = BOARD
  const edge = '#8fa6ff'
  return (
    <group>
      <mesh>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial
          color="#6f86ff"
          transparent
          opacity={0.1}
          roughness={0.05}
          metalness={0.4}
          side={2}
          depthWrite={false}
        />
      </mesh>
      {/* frame */}
      {(
        [
          [0, h / 2 + 0.07, w + 0.3, 0.14],
          [0, -h / 2 - 0.07, w + 0.3, 0.14],
          [-w / 2 - 0.07, 0, 0.14, h],
          [w / 2 + 0.07, 0, 0.14, h]
        ] as const
      ).map(([x, y, bw, bh], i) => (
        <mesh key={i} position={[x, y, 0]}>
          <boxGeometry args={[bw, bh, 0.22]} />
          <meshStandardMaterial color="#232a4a" metalness={0.8} roughness={0.35} />
        </mesh>
      ))}
      {/* glowing inner edge */}
      <mesh position={[0, h / 2, 0.12]}>
        <boxGeometry args={[w, 0.03, 0.03]} />
        <meshBasicMaterial color={edge} toneMapped={false} />
      </mesh>
      {/* legs, axle and wheels */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * (w / 2 - 0.4), 0, 0]}>
          <mesh position={[0, -h / 2 - 0.55, 0]}>
            <boxGeometry args={[0.16, 1.0, 0.16]} />
            <meshStandardMaterial color="#232a4a" metalness={0.8} roughness={0.35} />
          </mesh>
          {[-0.6, 0.6].map((z) => (
            <mesh key={z} position={[0, -h / 2 - 1.18, z]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.26, 0.26, 0.16, 20]} />
              <meshStandardMaterial color="#0e1226" metalness={0.5} roughness={0.6} />
            </mesh>
          ))}
          <mesh position={[0, -h / 2 - 1.0, 0]}>
            <boxGeometry args={[0.12, 0.12, 1.3]} />
            <meshStandardMaterial color="#232a4a" metalness={0.8} roughness={0.35} />
          </mesh>
        </group>
      ))}
      {/* the closed tray, hanging under the glass */}
      <mesh position={[0, BOARD.trayLine - 0.18, 0.18]}>
        <boxGeometry args={[w - 0.6, 0.32, 0.4]} />
        <meshStandardMaterial color="#1a2040" metalness={0.6} roughness={0.5} />
      </mesh>
    </group>
  )
}

function Card({
  task,
  placed,
  dragging,
  at,
  onDown
}: {
  task: TaskItem
  placed: Placed
  dragging: boolean
  at: { x: number; y: number } | null
  onDown: (id: string, e: { stopPropagation: () => void }) => void
}): React.JSX.Element {
  const key = `${task.description}|${task.priority}|${task.due}|${task.comments}|${task.status}|${task.people?.[0]}`
  const tex = useMemo(() => cardTexture(task, today()), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => tex.dispose(), [tex])
  const [hover, setHover] = useState(false)
  const pos: [number, number, number] =
    dragging && at ? [at.x, at.y, 0.45] : [placed.x, placed.y, hover ? 0.2 : 0.12]
  return (
    <mesh
      position={pos}
      scale={hover || dragging ? 1.05 : 1}
      onPointerDown={(e) => onDown(task.id, e)}
      onPointerOver={(e) => {
        e.stopPropagation()
        setHover(true)
        document.body.style.cursor = 'grab'
      }}
      onPointerOut={() => {
        setHover(false)
        document.body.style.cursor = ''
      }}
    >
      <planeGeometry args={[BOARD.card.w, BOARD.card.h]} />
      <meshBasicMaterial map={tex as Texture} transparent toneMapped={false} />
    </mesh>
  )
}

/** Eases the camera to a spot, and stops the moment you take hold of it. */
function Flight({
  controls,
  goal
}: {
  controls: React.RefObject<OrbitControlsImpl | null>
  goal: React.RefObject<{ pos: Vector3; target: Vector3 } | null>
}): null {
  const { camera } = useThree()
  useFrame((_, dt) => {
    const c = controls.current
    const g = goal.current
    if (!c || !g) return
    const k = 1 - Math.exp(-3.2 * dt)
    camera.position.lerp(g.pos, k)
    c.target.lerp(g.target, k)
    if (camera.position.distanceTo(g.pos) < 0.03) goal.current = null
  })
  return null
}

function Scene({
  tasks,
  onMove,
  onOpen,
  quality,
  onQuality,
  goal
}: {
  tasks: TaskItem[]
  onMove: (id: string, stage: Stage) => void
  onOpen: (id: string) => void
  quality: Quality
  onQuality: (q: Quality) => void
  goal: React.RefObject<{ pos: Vector3; target: Vector3 } | null>
}): React.JSX.Element {
  const controls = useRef<OrbitControlsImpl>(null)
  const boardRef = useRef<Group>(null)
  const { cards, overflow, closed } = useMemo(() => placeCards(tasks), [tasks])
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; moved: boolean } | null>(
    null
  )
  const start = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (controls.current) controls.current.enabled = !drag
  }, [drag])
  // Letting go anywhere (even outside the canvas) ends a drag.
  useEffect(() => {
    if (!drag) return
    const cancel = (): void => setDrag(null)
    window.addEventListener('pointercancel', cancel)
    return () => window.removeEventListener('pointercancel', cancel)
  }, [drag])

  const toBoard = (p: Vector3): { x: number; y: number } => {
    const l = boardRef.current!.worldToLocal(p.clone())
    return { x: l.x, y: l.y }
  }

  return (
    <>
      <color attach="background" args={['#05070f']} />
      <fog attach="fog" args={['#05070f', 22, 60]} />
      <ambientLight intensity={0.7} color="#8aa0ff" />
      <directionalLight position={[5, 9, 8]} intensity={1.4} color="#d6dcff" />
      <Stars radius={80} depth={30} count={quality === 'high' ? 2200 : 700} factor={3.5} fade />
      <Grid
        position={[0, 0, 0]}
        args={[40, 40]}
        cellSize={0.8}
        cellThickness={0.6}
        cellColor="#2b3a7a"
        sectionSize={4}
        sectionThickness={1.1}
        sectionColor="#5b78ff"
        fadeDistance={34}
        fadeStrength={1.4}
        infiniteGrid
      />
      <OrbitControls
        ref={controls}
        makeDefault
        enablePan={false}
        minDistance={3}
        maxDistance={26}
        minPolarAngle={0.5}
        maxPolarAngle={Math.PI / 2.05}
        target={VIEWS.overview.target}
        onStart={() => (goal.current = null)}
      />
      <Flight controls={controls} goal={goal} />
      <group ref={boardRef} position={[0, BOARD_Y, 0]}>
        <Cart />
        <Label
          text="Blocked"
          position={[-BOARD.w / 2 + 0.7, BOARD.shelfY + 0.42, 0.1]}
          width={1.3}
          size={40}
          color="#ff9a9a"
        />
        {COLUMNS.map((c, i) => (
          <group
            key={c.zone}
            onDoubleClick={(e) => {
              e.stopPropagation()
              goal.current = {
                pos: new Vector3(columnX(i) * 0.55, BOARD_Y + 0.4, 4.6),
                target: new Vector3(columnX(i), BOARD_Y - 0.2, 0)
              }
            }}
          >
            <Label text={c.label} position={[columnX(i), BOARD.colTop + 0.55, 0.1]} />
            <mesh position={[columnX(i), BOARD.colTop - 1.7, 0.02]}>
              <planeGeometry args={[BOARD.colW, 4.5]} />
              <meshBasicMaterial color="#6f86ff" transparent opacity={0.05} depthWrite={false} />
            </mesh>
          </group>
        ))}
        <Label
          text={closed ? `Closed · ${closed}` : 'Closed'}
          position={[0, BOARD.trayLine - 0.18, 0.4]}
          width={2.2}
          size={40}
          color="#9aa4c8"
        />
        {cards.map((p) => {
          const t = byId.get(p.id)
          if (!t) return null
          return (
            <Card
              key={p.id}
              task={t}
              placed={p}
              dragging={drag?.id === p.id}
              at={drag?.id === p.id ? drag : null}
              onDown={(id, e) => {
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
            color="#9fb0e0"
          />
        ))}
        {drag && (
          // While a card is held, a big invisible plane in front of the board catches the pointer.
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
      {quality === 'high' && (
        <EffectComposer>
          <Bloom intensity={0.7} luminanceThreshold={0.9} luminanceSmoothing={0.2} mipmapBlur />
        </EffectComposer>
      )}
      <PerformanceMonitor onDecline={() => onQuality('low')} />
    </>
  )
}

const KEY = 'nm.world.quality'

/** The tasks as a glass Kanban board on wheels: drag cards between columns, zoom in to read. */
export default function TasksWorld({
  tasks,
  onMove,
  onOpen
}: {
  tasks: TaskItem[]
  onMove: (id: string, stage: Stage) => void
  onOpen: (id: string) => void
}): React.JSX.Element {
  const [quality, setQuality] = useState<Quality>(
    () => (localStorage.getItem(KEY) as Quality | null) ?? 'high'
  )
  const goal = useRef<{ pos: Vector3; target: Vector3 } | null>(null)
  const fly = (v: keyof typeof VIEWS): void => {
    goal.current = { pos: VIEWS[v].pos.clone(), target: VIEWS[v].target.clone() }
  }
  const open = tasks.filter((t) => t.status === 'open').length
  const btn =
    'rounded-full border border-white/25 bg-black/40 px-3 py-1 font-semibold backdrop-blur hover:bg-black/60'
  return (
    <div
      className="relative h-full min-h-[360px] overflow-hidden rounded-2xl"
      data-testid="tasks-world"
    >
      <Canvas
        dpr={quality === 'high' ? [1, 1.75] : 1}
        camera={{ position: VIEWS.overview.pos.toArray(), fov: 45 }}
        gl={{ antialias: quality === 'high', powerPreference: 'high-performance' }}
      >
        <Scene
          tasks={tasks}
          onMove={onMove}
          onOpen={onOpen}
          quality={quality}
          onQuality={(q) => {
            setQuality(q)
            localStorage.setItem(KEY, q)
          }}
          goal={goal}
        />
      </Canvas>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-3 text-xs text-white/80">
        <p className="rounded-xl bg-black/40 px-3 py-2 backdrop-blur">
          {open} open · drag a card to move it · click to open · double-click a column to zoom
        </p>
        <div className="pointer-events-auto flex gap-1.5">
          <button className={btn} onClick={() => fly('board')}>
            Zoom to board
          </button>
          <button className={btn} onClick={() => fly('overview')}>
            Whole cart
          </button>
        </div>
      </div>
    </div>
  )
}
