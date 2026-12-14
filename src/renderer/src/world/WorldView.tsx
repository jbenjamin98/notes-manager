import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import {
  Html,
  OrbitControls,
  PerformanceMonitor,
  Stars,
  useGLTF,
  useProgress
} from '@react-three/drei'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { Box3, Vector3, type Group } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import Agent, { type Spot } from './Agent'
import { MODELS } from './assets'
import { Ground } from './ground'
import { hash01, LOOK, zoneOf, type Zone } from './look'
import MailboxCapture from './MailboxCapture'
import type { Quality, WorldActions, WorldItem } from './types'

const ISLAND_WIDTH = 18

/** Rough layout of the island, in -1..1 fractions: where each source's things gather. */
const ANCHOR: Record<Zone, [number, number]> = {
  meeting: [0.05, 0.1],
  email: [-0.5, 0.35],
  chat: [0.5, -0.3]
}

/** A seeded random stream, so the layout is the same every visit. */
const seeded = (s: string): (() => number) => {
  let n = 0
  return () => hash01(s, n++)
}

/** Scale a model so its largest dimension (or height) is `size`, and stand it on y = 0. */
function fit(scene: Group, size: number, by: 'height' | 'width' = 'height'): number {
  const b = new Box3().setFromObject(scene)
  const d = b.getSize(new Vector3())
  return size / (by === 'height' ? d.y : Math.max(d.x, d.z))
}

function Island({ onGround }: { onGround: (g: Ground) => void }): React.JSX.Element {
  const gltf = useGLTF(MODELS.island, false)
  const ref = useRef<Group>(null)
  const scale = useMemo(() => fit(gltf.scene, ISLAND_WIDTH, 'width'), [gltf])
  useEffect(() => {
    const g = ref.current
    if (!g) return
    // Centre it on the origin and measure the walkable top.
    g.position.set(0, 0, 0)
    g.updateWorldMatrix(true, true)
    const box = new Box3().setFromObject(g)
    const c = box.getCenter(new Vector3())
    g.position.set(-c.x, -box.max.y * 0.85, -c.z)
    g.updateWorldMatrix(true, true)
    const gr = new Ground(g)
    onGround(gr)
  }, [onGround, scale])
  return (
    <group ref={ref} scale={scale}>
      <primitive object={gltf.scene} />
    </group>
  )
}

function Prop({
  url,
  size,
  at,
  ground,
  label,
  onClick
}: {
  url: string
  size: number
  at: [number, number]
  ground: Ground
  label?: string
  onClick?: () => void
}): React.JSX.Element {
  const gltf = useGLTF(url, false)
  const scene = useMemo(() => gltf.scene.clone(true), [gltf])
  const scale = useMemo(() => fit(scene, size), [scene, size])
  const y = ground.y(at[0], at[1])
  return (
    <group
      position={[at[0], y, at[1]]}
      scale={scale}
      rotation={[0, hash01(url) * 6, 0]}
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation()
              onClick()
            }
          : undefined
      }
      onPointerOver={onClick ? () => (document.body.style.cursor = 'pointer') : undefined}
      onPointerOut={onClick ? () => (document.body.style.cursor = '') : undefined}
    >
      <primitive object={scene} />
      {label && (
        <Html position={[0, size / scale + 0.4, 0]} center zIndexRange={[5, 0]}>
          <span className="pointer-events-none rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-white/90">
            {label}
          </span>
        </Html>
      )}
    </group>
  )
}

function Shape({ item }: { item: WorldItem }): React.JSX.Element {
  const look = LOOK[item.kind]
  const bob = useRef<Group>(null)
  const phase = useMemo(() => hash01(item.id, 7) * 6, [item.id])
  useFrame(({ clock }) => {
    const g = bob.current
    if (!g) return
    const t = clock.elapsedTime
    g.position.y = 0.75 + Math.sin(t * (item.urgent ? 2.4 : 1.2) + phase) * 0.12
    g.rotation.y = t * 0.6 + phase
  })
  const geo =
    look.shape === 'crystal' ? (
      <octahedronGeometry args={[0.34, 0]} />
    ) : look.shape === 'cube' ? (
      <boxGeometry args={[0.45, 0.45, 0.45]} />
    ) : look.shape === 'cone' ? (
      <coneGeometry args={[0.32, 0.65, 4]} />
    ) : look.shape === 'ring' ? (
      <torusGeometry args={[0.28, 0.08, 10, 24]} />
    ) : look.shape === 'tetra' ? (
      <tetrahedronGeometry args={[0.38, 0]} />
    ) : (
      <icosahedronGeometry args={[0.3, 1]} />
    )
  return (
    <group ref={bob} scale={look.shape === 'crystal' ? [0.9, 1.4, 0.9] : 1}>
      <mesh>
        {geo}
        <meshStandardMaterial
          color={look.color}
          emissive={look.color}
          emissiveIntensity={item.urgent ? 2.4 : 1.4}
          toneMapped={false}
          roughness={0.35}
        />
      </mesh>
      {item.filed === 'pending' && (
        // Filed on its own and not looked at yet: a small yellow ring marks it.
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.45, 0]}>
          <torusGeometry args={[0.32, 0.025, 8, 32]} />
          <meshBasicMaterial color="#ffe14d" toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

function ItemCard({
  item,
  actions,
  onDone
}: {
  item: WorldItem
  actions: WorldActions
  onDone: () => void
}): React.JSX.Element {
  const look = LOOK[item.kind]
  const todo = item.kind === 'ask' || item.kind === 'promise' || item.kind === 'action'
  const [busy, setBusy] = useState(false)
  const run = (f: () => Promise<void>, close = true): void => {
    setBusy(true)
    void f()
      .catch(() => undefined)
      .finally(() => {
        setBusy(false)
        if (close) onDone()
      })
  }
  const btn =
    'rounded-lg border border-white/25 bg-white/10 px-2 py-1 text-[11px] font-semibold hover:bg-white/20 disabled:opacity-50'
  return (
    <div
      className="w-64 rounded-2xl border border-white/20 bg-black/80 p-3 text-xs text-white shadow-xl backdrop-blur"
      data-testid="world-card"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="mb-1 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full" style={{ background: look.color }} />
        <span className="font-semibold">{look.label}</span>
        {item.filed === 'pending' && <mark className="rounded px-1 text-[10px]">Auto</mark>}
        <button
          aria-label="Close"
          className="ml-auto text-white/60 hover:text-white"
          onClick={onDone}
        >
          ✕
        </button>
      </div>
      <p className="text-[13px] leading-snug">{item.text}</p>
      <p className="mt-1 text-[11px] text-white/60">
        {item.sourceLabel}
        {item.due ? ` · due ${item.due}` : ''}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {item.filed ? (
          <>
            {item.filed === 'pending' && (
              <button
                className={btn}
                disabled={busy}
                onClick={() => run(() => actions.filedReviewed(item.id))}
              >
                Looks right
              </button>
            )}
            <button
              className={btn}
              disabled={busy}
              onClick={() => run(() => actions.filedUndo(item.id))}
            >
              Undo
            </button>
          </>
        ) : (
          <>
            <button
              className={btn}
              disabled={busy}
              onClick={() => run(() => actions.accept(item.id))}
            >
              {todo ? 'Add as task' : 'Keep'}
            </button>
            <button
              className={btn}
              disabled={busy}
              onClick={() => run(() => actions.dismiss(item.id))}
            >
              Not pertinent
            </button>
          </>
        )}
        <button
          className={btn}
          disabled={busy}
          onClick={() => run(() => actions.openSource(item.id), false)}
        >
          Open source
        </button>
      </div>
    </div>
  )
}

/** Shown over the canvas (not inside it) while the models stream in. */
function LoadingBar(): React.JSX.Element | null {
  const { progress, active } = useProgress()
  if (!active && progress >= 100) return null
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center">
      <div className="w-44 text-center text-xs text-white/80">
        Loading the world…
        <div className="mt-2 h-1 overflow-hidden rounded bg-white/20">
          <div className="h-full bg-sky-400" style={{ width: `${Math.round(progress)}%` }} />
        </div>
      </div>
    </div>
  )
}

/** Eases the camera target toward the agent while "Follow" is on, or toward a double-clicked thing. */
function CameraRig({
  controls,
  focus
}: {
  controls: React.RefObject<OrbitControlsImpl | null>
  focus: React.RefObject<Vector3 | null>
}): null {
  useFrame((_, dt) => {
    const c = controls.current
    const f = focus.current
    if (!c || !f) return
    c.target.lerp(f, 1 - Math.exp(-3 * dt))
  })
  return null
}

function Scene({
  items,
  actions,
  quality,
  onQuality,
  follow,
  openSignal,
  focusRef,
  onMailbox
}: {
  items: WorldItem[]
  actions: WorldActions
  quality: Quality
  onQuality: (q: Quality) => void
  follow: boolean
  openSignal: number
  focusRef: React.RefObject<Vector3 | null>
  onMailbox: () => void
}): React.JSX.Element {
  const [ground, setGround] = useState<Ground | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const controls = useRef<OrbitControlsImpl>(null)

  const layout = useMemo(() => {
    if (!ground) return null
    const mail = ground.near(...ANCHOR.email, 0.04, seeded('mail'))
    const tree = ground.near(...ANCHOR.chat, 0.04, seeded('tree'))
    const spots: Spot[] = items.map((item) => {
      const z = zoneOf(item.sourceType)
      const [ax, az] = z === 'email' ? ANCHOR.email : z === 'chat' ? ANCHOR.chat : ANCHOR.meeting
      const [x, zz] = ground.near(ax, az, 0.3, seeded(item.id))
      return { x, z: zz, item }
    })
    return { mail, tree, spots, home: ground.near(0, 0, 0.1, seeded('home')) }
  }, [ground, items])

  const sel = items.find((i) => i.id === selected) ?? null
  const selSpot = layout?.spots.find((s) => s.item?.id === selected)

  useEffect(() => {
    // Keep the camera on the island's middle unless something else is being followed.
    if (!follow && ground) focusRef.current = null
  }, [follow, ground, focusRef])

  return (
    <>
      <color attach="background" args={['#060913']} />
      <fog attach="fog" args={['#060913', 28, 70]} />
      <ambientLight intensity={0.55} color="#8aa0ff" />
      <directionalLight position={[8, 14, 6]} intensity={1.6} color="#cfd8ff" />
      <hemisphereLight args={['#9db4ff', '#241a3a', 0.5]} />
      <Stars radius={90} depth={40} count={quality === 'high' ? 3000 : 900} factor={4} fade />
      <OrbitControls
        ref={controls}
        makeDefault
        enablePan={false}
        minDistance={5}
        maxDistance={34}
        maxPolarAngle={Math.PI / 2.15}
        target={[0, 1, 0]}
      />
      <CameraRig controls={controls} focus={focusRef} />
      <Suspense fallback={null}>
        <Island onGround={setGround} />
        {ground && layout && (
          <>
            <Prop
              url={MODELS.mailbox}
              size={2.1}
              at={layout.mail}
              ground={ground}
              label="Email · click to capture"
              onClick={onMailbox}
            />
            <Prop url={MODELS.tree} size={5} at={layout.tree} ground={ground} label="Chat" />
            {layout.spots.map((s) => (
              <group
                key={s.item!.id}
                position={[s.x, ground.y(s.x, s.z), s.z]}
                onClick={(e) => {
                  e.stopPropagation()
                  setSelected(s.item!.id)
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  focusRef.current = new Vector3(s.x, ground.y(s.x, s.z) + 0.8, s.z)
                }}
                onPointerOver={() => (document.body.style.cursor = 'pointer')}
                onPointerOut={() => (document.body.style.cursor = '')}
              >
                <Shape item={s.item!} />
              </group>
            ))}
            {sel && selSpot && (
              <Html
                position={[selSpot.x, ground.y(selSpot.x, selSpot.z) + 1.6, selSpot.z]}
                center
                zIndexRange={[30, 0]}
              >
                <ItemCard item={sel} actions={actions} onDone={() => setSelected(null)} />
              </Html>
            )}
            <Agent
              ground={ground}
              spots={layout.spots}
              home={layout.home}
              ask={actions.ask}
              openSignal={openSignal}
              onUrgent={(s) =>
                s.item?.urgent ? `${LOOK[s.item.kind].label}: ${s.item.text}` : null
              }
              followRef={focusRef}
              follow={follow}
            />
          </>
        )}
      </Suspense>
      {quality === 'high' && (
        <EffectComposer>
          <Bloom intensity={0.9} luminanceThreshold={0.9} luminanceSmoothing={0.2} mipmapBlur />
        </EffectComposer>
      )}
      <PerformanceMonitor onDecline={() => onQuality('low')} />
    </>
  )
}

const KEY = 'nm.world.quality'

/** The 3D Insights world: an island at night where the Co-Pilot wanders among what was found. */
export default function WorldView({
  items,
  actions
}: {
  items: WorldItem[]
  actions: WorldActions
}): React.JSX.Element {
  const [quality, setQuality] = useState<Quality>(
    () => (localStorage.getItem(KEY) as Quality | null) ?? 'high'
  )
  const [follow, setFollow] = useState(false)
  const [openSignal, setOpenSignal] = useState(0)
  // null = closed; otherwise the text typed (or dropped) into the mailbox.
  const [capture, setCapture] = useState<string | null>(null)
  const focus = useRef<Vector3 | null>(null)
  const setQ = (q: Quality): void => {
    setQuality(q)
    localStorage.setItem(KEY, q)
  }
  return (
    <div
      className="relative h-full min-h-[360px] overflow-hidden rounded-2xl"
      data-testid="world-view"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const t = e.dataTransfer.getData('text/plain').trim()
        if (!t) return
        e.preventDefault()
        setCapture(t.slice(0, 2000))
      }}
    >
      <Canvas
        dpr={quality === 'high' ? [1, 1.75] : 1}
        camera={{ position: [0, 9, 15], fov: 45 }}
        gl={{ antialias: quality === 'high', powerPreference: 'high-performance' }}
        onPointerMissed={() => undefined}
      >
        <Scene
          items={items}
          actions={actions}
          quality={quality}
          onQuality={setQ}
          follow={follow}
          openSignal={openSignal}
          focusRef={focus}
          onMailbox={() => setCapture((c) => c ?? '')}
        />
      </Canvas>
      <LoadingBar />
      {capture !== null && (
        <MailboxCapture
          key={capture === '' ? 'new' : 'drop'}
          initial={capture}
          onCapture={actions.capture}
          onClose={() => setCapture(null)}
        />
      )}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-3 text-xs text-white/80">
        <Legend />
        <div className="pointer-events-auto flex gap-1.5">
          <button
            aria-pressed={follow}
            className={`rounded-full border border-white/25 px-3 py-1 font-semibold backdrop-blur ${follow ? 'bg-sky-500/70' : 'bg-black/40 hover:bg-black/60'}`}
            onClick={() => setFollow((f) => !f)}
          >
            Follow agent
          </button>
          <button
            className="rounded-full border border-white/25 bg-black/40 px-3 py-1 font-semibold backdrop-blur hover:bg-black/60"
            onClick={() => setOpenSignal((n) => n + 1)}
          >
            Talk
          </button>
          <button
            title="Lower quality runs smoother on slow computers"
            className="rounded-full border border-white/25 bg-black/40 px-3 py-1 font-semibold backdrop-blur hover:bg-black/60"
            onClick={() => setQ(quality === 'high' ? 'low' : 'high')}
          >
            {quality === 'high' ? 'High quality' : 'Light mode'}
          </button>
        </div>
      </div>
      {items.length === 0 && (
        <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-xs text-white/70">
          Nothing found yet. Things from your meetings, email and chat will appear here.
        </p>
      )}
    </div>
  )
}

function Legend(): React.JSX.Element {
  return (
    <ul className="pointer-events-none space-y-0.5 rounded-xl bg-black/40 px-3 py-2 backdrop-blur">
      {(['ask', 'decision', 'risk', 'question', 'change', 'fact'] as const).map((k) => (
        <li key={k} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: LOOK[k].color }} />
          {LOOK[k].label}
        </li>
      ))}
    </ul>
  )
}
