import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, useGLTF } from '@react-three/drei'
import {
  CanvasTexture,
  Color,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
  type BufferGeometry,
  type Group,
  type InstancedMesh,
  type Mesh
} from 'three'
import type { NoteSummary } from '@shared/contract'
import Agent, { type Spot } from './Agent'
import type { AgentChat } from './chat'
import { MODELS } from './assets'
import { CameraStart, Island } from './common'
import { labelTexture } from './cardTexture'
import { hash01, LOOK } from './look'
import type { SceneId, WorldItem } from './types'
import { FlatFloor } from './walk'

const HX = 11
const HZ = 7.5
const WALL_H = 8
/** The generated bookshelf (a unit box) is scaled by SHELF; its four shelf tops, in model units. */
const SHELF = 3.2
const SHELF_W = 3.75
const INNER = 2.9
const ROWS = [-0.8, -0.46, -0.14, 0.18].map((y) => (y + 1) * SHELF + 0.03)

/** Painted textures for the room: floor boards, striped wallpaper, a round rug. */
function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  return t
}
const floorTexture = (): CanvasTexture =>
  paint(512, 512, (g) => {
    for (let i = 0; i < 8; i++) {
      const l = 36 + ((i * 37) % 9)
      g.fillStyle = `hsl(28 48% ${l}%)`
      g.fillRect(0, i * 64, 512, 64)
      g.fillStyle = 'rgba(0,0,0,0.35)'
      g.fillRect(0, i * 64, 512, 3)
      for (let k = 0; k < 40; k++) {
        g.fillStyle = `rgba(0,0,0,${0.03 + ((k * 7) % 5) * 0.01})`
        g.fillRect((k * 97 + i * 53) % 512, i * 64 + 6, 60 + ((k * 31) % 90), 2)
      }
      const j = (i * 173) % 512
      g.fillStyle = 'rgba(0,0,0,0.3)'
      g.fillRect(j, i * 64, 3, 64)
    }
  })
const wallTexture = (): CanvasTexture =>
  paint(256, 256, (g) => {
    g.fillStyle = '#6b3f2a'
    g.fillRect(0, 0, 256, 256)
    for (let x = 0; x < 256; x += 32) {
      g.fillStyle = 'rgba(255,214,150,0.10)'
      g.fillRect(x, 0, 16, 256)
    }
    g.fillStyle = 'rgba(255,214,150,0.18)'
    for (let y = 16; y < 256; y += 64) for (let x = 8; x < 256; x += 32) g.fillRect(x, y, 3, 3)
  })
const rugTexture = (): CanvasTexture =>
  paint(512, 512, (g) => {
    g.clearRect(0, 0, 512, 512)
    const ring = (r: number, col: string): void => {
      g.fillStyle = col
      g.beginPath()
      g.arc(256, 256, r, 0, Math.PI * 2)
      g.fill()
    }
    ring(250, '#d8a64a')
    ring(238, '#7d1f2b')
    ring(190, '#d8a64a')
    ring(182, '#a8323f')
    ring(120, '#2c4a7a')
    ring(112, '#d8a64a')
    ring(104, '#7d1f2b')
    g.strokeStyle = '#e8c577'
    g.lineWidth = 3
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      g.beginPath()
      g.moveTo(256 + Math.cos(a) * 126, 256 + Math.sin(a) * 126)
      g.lineTo(256 + Math.cos(a) * 178, 256 + Math.sin(a) * 178)
      g.stroke()
    }
  })

interface Book {
  x: number
  y: number
  w: number
  h: number
  color: string
  lean: number
  note: NoteSummary
}

const PALETTE: Record<string, string[]> = {
  meeting: ['#2f6fb0', '#3a8f9b', '#27537f', '#4a7bd0', '#2a8c78'],
  adhoc: ['#b5651d', '#c9892e', '#8a3b2b', '#a8582f', '#d19a4a'],
  inbox: ['#7a4fa3', '#9b5fb8', '#5d3d8a', '#8d6fc9', '#a24f8a']
}

/** Shelve notes left to right across the shelf units, newest first, row by row from the top. */
function shelve(notes: NoteSummary[], units: number): Book[] {
  const books: Book[] = []
  const total = units * SHELF_W
  const slotOf = (x: number): number => Math.floor((x + total / 2) / SHELF_W)
  let row = ROWS.length - 1
  let x = -total / 2 + (SHELF_W - INNER) / 2
  for (const n of notes) {
    const w = 0.12 + hash01(n.id, 1) * hash01(n.id, 6) * 0.3
    const h = 0.5 + hash01(n.id, 2) * 0.5
    // Stay inside one shelf unit: jump to the next one when it will not fit.
    const slotStart = -total / 2 + slotOf(x) * SHELF_W + (SHELF_W - INNER) / 2
    if (x + w > slotStart + INNER) x = slotStart + SHELF_W
    if (x + w > total / 2) {
      x = -total / 2 + (SHELF_W - INNER) / 2
      row--
      if (row < 0) break
    }
    const pal = PALETTE[n.type] ?? PALETTE.adhoc
    books.push({
      x: x + w / 2,
      y: ROWS[row] + h / 2,
      w,
      h,
      color: pal[Math.floor(hash01(n.id, 3) * pal.length)],
      lean: hash01(n.id, 4) > 0.85 ? (hash01(n.id, 5) - 0.5) * 0.35 : 0,
      note: n
    })
    x += w + 0.02
  }
  return books
}

function Wall({
  title,
  notes,
  units,
  onHover,
  onOpen
}: {
  title: string
  notes: NoteSummary[]
  units: number
  onHover: (b: Book | null) => void
  onOpen: (path: string) => void
}): React.JSX.Element {
  const books = useMemo(() => shelve(notes, units), [notes, units])
  const shelfGltf = useGLTF(MODELS.bookshelf, false)
  const shelfScene = useMemo(() => shelfGltf.scene, [shelfGltf])
  const mesh = useRef<InstancedMesh>(null)
  const tex = useMemo(() => labelTexture(title, 56, '#ffe9b0'), [title])
  const gltf = useGLTF(MODELS.book, false)
  const geometry = useMemo(() => {
    let g: BufferGeometry | null = null
    gltf.scene.traverse((o) => {
      if (!g && (o as Mesh).isMesh) g = (o as Mesh).geometry
    })
    return g as BufferGeometry | null
  }, [gltf])
  const pull = useRef<number[]>([])
  const hovered = useRef(-1)
  const dummy = useMemo(() => new Object3D(), [])
  /** Book i: standing on its shelf with the spine out; `p` (0..1) slides it forward and tips it. */
  const place = (i: number, p: number): void => {
    const b = books[i]
    const o = dummy
    o.position.set(b.x, b.y + 0.05 * p, 0.12 + 0.42 * p)
    o.rotation.set(-0.32 * p, -Math.PI / 2, b.lean * (1 - p))
    o.scale.set(0.5 / 1.44, b.h / 2, b.w / 0.38)
    o.updateMatrix()
    mesh.current!.setMatrixAt(i, o.matrix)
  }
  useLayoutEffect(() => {
    const m = mesh.current
    if (!m) return
    pull.current = books.map(() => 0)
    books.forEach((b, i) => {
      place(i, 0)
      m.setColorAt(
        i,
        new Color(b.color).offsetHSL(
          (hash01(b.note.id, 7) - 0.5) * 0.04,
          0,
          (hash01(b.note.id, 8) - 0.5) * 0.12
        )
      )
    })
    m.count = books.length
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [books, geometry])
  // The hovered book eases out of the shelf; the others ease back in.
  useFrame((_, dt) => {
    const m = mesh.current
    if (!m) return
    let dirty = false
    const k = 1 - Math.exp(-dt * 14)
    pull.current.forEach((p, i) => {
      const goal = hovered.current === i ? 1 : 0
      if (Math.abs(goal - p) < 0.002) {
        if (p !== goal) {
          pull.current[i] = goal
          place(i, goal)
          dirty = true
        }
        return
      }
      pull.current[i] = p + (goal - p) * k
      place(i, pull.current[i])
      dirty = true
    })
    if (dirty) m.instanceMatrix.needsUpdate = true
  })
  return (
    <group>
      {/* the generated bookshelves, side by side */}
      {Array.from({ length: units }, (_, i) => (
        <primitive
          key={i}
          object={shelfScene.clone(true)}
          position={[(i - (units - 1) / 2) * SHELF_W, SHELF, 0]}
          scale={SHELF}
        />
      ))}
      <mesh position={[0, SHELF * 2 + 0.55, 0.3]}>
        <planeGeometry args={[5, (5 * 96) / 512]} />
        <meshBasicMaterial map={tex} transparent toneMapped={false} />
      </mesh>
      <instancedMesh
        ref={mesh}
        args={[undefined, undefined, Math.max(1, books.length)]}
        onPointerMove={(e) => {
          e.stopPropagation()
          hovered.current = e.instanceId ?? -1
          if (e.instanceId !== undefined) onHover(books[e.instanceId] ?? null)
        }}
        onPointerOut={() => {
          hovered.current = -1
          onHover(null)
          document.body.style.cursor = ''
        }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onClick={(e) => {
          e.stopPropagation()
          const b = e.instanceId !== undefined ? books[e.instanceId] : null
          if (b) onOpen(b.note.path)
        }}
      >
        {geometry ? (
          <primitive object={geometry} attach="geometry" />
        ) : (
          <boxGeometry args={[1, 1, 1]} />
        )}
        <meshStandardMaterial roughness={0.55} />
      </instancedMesh>
    </group>
  )
}

/** One insight, shown as a glowing shape on the archive table. */
function Relic({
  item,
  angle,
  onPick
}: {
  item: WorldItem
  angle: number
  onPick: () => void
}): React.JSX.Element {
  const look = LOOK[item.kind]
  const g = useRef<Group>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (g.current) {
      g.current.position.y = 1.9 + Math.sin(t * 1.2 + angle * 3) * 0.1
      g.current.rotation.y = t * 0.6 + angle
    }
  })
  const geo =
    look.shape === 'crystal' ? (
      <octahedronGeometry args={[0.3, 0]} />
    ) : look.shape === 'cube' ? (
      <boxGeometry args={[0.4, 0.4, 0.4]} />
    ) : look.shape === 'cone' ? (
      <coneGeometry args={[0.28, 0.58, 4]} />
    ) : look.shape === 'ring' ? (
      <torusGeometry args={[0.25, 0.07, 10, 24]} />
    ) : look.shape === 'tetra' ? (
      <tetrahedronGeometry args={[0.34, 0]} />
    ) : (
      <icosahedronGeometry args={[0.27, 1]} />
    )
  return (
    <group position={[Math.cos(angle) * 1.55, 0, Math.sin(angle) * 1.55]}>
      <group
        ref={g}
        onClick={(e) => {
          e.stopPropagation()
          onPick()
        }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <mesh>
          {geo}
          <meshStandardMaterial
            color={look.color}
            emissive={look.color}
            emissiveIntensity={item.urgent ? 2.4 : 1.5}
            toneMapped={false}
            roughness={0.35}
          />
        </mesh>
        {item.filed === 'pending' && (
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.42, 0]}>
            <torusGeometry args={[0.3, 0.025, 8, 32]} />
            <meshBasicMaterial color="#ffe14d" toneMapped={false} />
          </mesh>
        )}
      </group>
    </group>
  )
}

/** The library: shelves of notes (open one to read it), the archive of insights, and a small island to go back to. */
export default function LibraryScene({
  notes,
  items,
  chat,
  onScene,
  onOpenNote,
  onOpenItem
}: {
  notes: NoteSummary[]
  items: WorldItem[]
  chat: AgentChat
  onScene: (s: SceneId) => void
  onOpenNote: (path: string) => void
  onOpenItem: (id: string) => void
}): React.JSX.Element {
  const [hover, setHover] = useState<Book | null>(null)
  const real = useMemo(() => notes.filter((n) => !n.isConflict), [notes])
  const by = useMemo(() => {
    const sorted = [...real].sort((a, b) => b.date.localeCompare(a.date))
    return {
      meeting: sorted.filter((n) => n.type === 'meeting').slice(0, 220),
      adhoc: sorted.filter((n) => n.type === 'adhoc').slice(0, 220),
      inbox: sorted.filter((n) => n.type === 'inbox').slice(0, 220)
    }
  }, [real])
  const floor = useMemo(
    () =>
      new FlatFloor(HX - 1.5, HZ - 1.5, 0, [
        [0, -0.5, 2.4, 2.4],
        [6.5, 3.8, 1.8, 1.8]
      ]),
    []
  )
  const spots: Spot[] = useMemo(
    () => [
      { x: 0, z: 2.3, poi: 'archive' },
      { x: -5, z: -4.5, poi: 'meetings' },
      { x: 0, z: -4.8, poi: 'notes' },
      { x: 5, z: -4.5, poi: 'inbox' },
      { x: 6.5, z: 2, poi: 'island' }
    ],
    []
  )
  const relics = items.slice(0, 18)
  const tex = useMemo(() => ({ floor: floorTexture(), wall: wallTexture(), rug: rugTexture() }), [])
  useMemo(() => {
    tex.floor.repeat.set(5, 4)
    tex.wall.repeat.set(6, 2)
  }, [tex])
  const lampA = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (lampA.current) lampA.current.position.y = 6.6 + Math.sin(clock.elapsedTime * 0.7) * 0.05
  })
  return (
    <>
      <CameraStart
        pos={[0, 4.6, 12.5]}
        target={[0, 3, -3]}
        min={3}
        max={18}
        maxPolar={Math.PI / 1.95}
      />
      <color attach="background" args={['#0b0805']} />
      <ambientLight intensity={1.2} color="#ffd9a8" />
      <pointLight position={[0, 6, 2]} intensity={90} color="#ffcf8a" distance={26} />
      <pointLight position={[-7, 4, -4]} intensity={30} color="#ffb870" distance={14} />
      <pointLight position={[7, 4, -4]} intensity={30} color="#ffb870" distance={14} />
      {/* the room */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <planeGeometry args={[HX * 2, HZ * 2]} />
        <meshStandardMaterial map={tex.floor} roughness={0.7} />
      </mesh>
      <mesh position={[0, 4, -HZ]}>
        <planeGeometry args={[HX * 2, WALL_H * 1.1]} />
        <meshStandardMaterial map={tex.wall} roughness={1} />
      </mesh>
      <mesh position={[-HX, 4, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[HZ * 2, WALL_H * 1.1]} />
        <meshStandardMaterial map={tex.wall} roughness={1} />
      </mesh>
      <mesh position={[HX, 4, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[HZ * 2, WALL_H * 1.1]} />
        <meshStandardMaterial map={tex.wall} roughness={1} />
      </mesh>
      <mesh position={[0, WALL_H + 0.2, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[HX * 2, HZ * 2]} />
        <meshStandardMaterial color="#1a0f08" />
      </mesh>
      {/* a round rug under the archive table */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, -0.5]}>
        <circleGeometry args={[4.6, 48]} />
        <meshStandardMaterial map={tex.rug} transparent roughness={1} />
      </mesh>
      <group ref={lampA} position={[0, 0, 3.2]}>
        <mesh position={[0, 0, 0]}>
          <sphereGeometry args={[0.22, 14, 14]} />
          <meshBasicMaterial color="#ffd98a" toneMapped={false} />
        </mesh>
      </group>
      {/* shelves: notes in the middle, meetings left, the rest right */}
      <group position={[0, 0, -HZ + 0.8]}>
        <Wall title="Notes" notes={by.adhoc} units={5} onHover={setHover} onOpen={onOpenNote} />
      </group>
      <group position={[-HX + 0.8, 0, -1]} rotation={[0, Math.PI / 2, 0]}>
        <Wall
          title="Meetings"
          notes={by.meeting}
          units={3}
          onHover={setHover}
          onOpen={onOpenNote}
        />
      </group>
      <group position={[HX - 0.8, 0, -1]} rotation={[0, -Math.PI / 2, 0]}>
        <Wall
          title="Inbox & more"
          notes={by.inbox}
          units={3}
          onHover={setHover}
          onOpen={onOpenNote}
        />
      </group>
      {hover && (
        <Html
          position={[0, 0.5, 0]}
          fullscreen
          style={{ pointerEvents: 'none' }}
          zIndexRange={[0, 0]}
        >
          <span className="absolute top-20 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white">
            {hover.note.title} · {hover.note.date}
          </span>
        </Html>
      )}
      {/* the archive: insights as glowing relics on a round table */}
      <group position={[0, 0, -0.5]}>
        <mesh position={[0, 0.65, 0]}>
          <cylinderGeometry args={[1.0, 1.25, 1.3, 28]} />
          <meshStandardMaterial color="#5c4130" roughness={0.7} />
        </mesh>
        <mesh position={[0, 1.33, 0]}>
          <cylinderGeometry args={[2.3, 2.3, 0.1, 40]} />
          <meshStandardMaterial color="#7a5a3c" roughness={0.6} />
        </mesh>
        {relics.map((it, i) => (
          <group key={it.id} position={[0, 0, 0]}>
            <Relic
              item={it}
              angle={(i / Math.max(1, relics.length)) * Math.PI * 2}
              onPick={() => onOpenItem(it.id)}
            />
          </group>
        ))}
        <mesh position={[0, 2.95, 0]}>
          <planeGeometry args={[3, (3 * 96) / 512]} />
          <meshBasicMaterial
            map={useMemo(() => labelTexture('The Archive · insights', 42, '#ffe9b0'), [])}
            transparent
            toneMapped={false}
          />
        </mesh>
        {relics.length === 0 && (
          <Html position={[0, 2, 0]} center zIndexRange={[0, 0]}>
            <span className="pointer-events-none rounded-full bg-black/50 px-2 py-0.5 text-[11px] whitespace-nowrap text-white/80">
              Insights will rest here
            </span>
          </Html>
        )}
      </group>
      {/* a small island on a table: the way back */}
      <group position={[6.5, 0, 3.8]}>
        <mesh position={[0, 0.7, 0]}>
          <boxGeometry args={[2.6, 0.12, 2.6]} />
          <meshStandardMaterial color="#6a4a2c" roughness={0.7} />
        </mesh>
        {[-1, 1].flatMap((x) =>
          [-1, 1].map((z) => (
            <mesh key={`${x}${z}`} position={[x * 1.1, 0.33, z * 1.1]}>
              <boxGeometry args={[0.14, 0.7, 0.14]} />
              <meshStandardMaterial color="#4a2e16" />
            </mesh>
          ))
        )}
        <group
          position={[0, 1.55, 0]}
          scale={0.17}
          onClick={(e) => {
            e.stopPropagation()
            onScene('island')
          }}
          onPointerOver={() => (document.body.style.cursor = 'pointer')}
          onPointerOut={() => (document.body.style.cursor = '')}
        >
          <Island width={12} />
        </group>
        <Html position={[0, 2.7, 0]} center zIndexRange={[0, 0]}>
          <span className="pointer-events-none rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-white/90">
            Back to the island
          </span>
        </Html>
      </group>
      <Agent ground={floor} spots={spots} home={[0, 3.2]} chat={chat} />
    </>
  )
}
