import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Billboard, Line, OrbitControls, PerformanceMonitor, Stars } from '@react-three/drei'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import type { Group } from 'three'
import type { RelationGraph } from '@shared/contract'
import { labelTexture } from './cardTexture'
import { hash01 } from './look'
import type { Quality } from './types'

type Graph = RelationGraph
type Edge = Graph['edges'][number]
type Node = Graph['nodes'][number]

const DAY = 86_400_000
const KEY = 'nm.world.quality'
const COLOR: Record<string, string> = {
  person: '#ffd166',
  customer: '#5eead4',
  system: '#6ec6ff',
  project: '#c792ff',
  place: '#ff9f6e',
  event: '#ff6b6b',
  topic: '#9aa8ff'
}
const KIND_COLOR: Record<string, string> = {
  works_with: '#8fd3ff',
  reports_to: '#ffd166',
  manages: '#ffd166',
  owns: '#c792ff',
  customer_of: '#5eead4',
  sponsors: '#ff9f6e',
  blocked_by: '#ff6b6b',
  depends_on: '#ff8fa3',
  part_of: '#b6c2ff'
}
const KIND_TEXT: Record<string, string> = {
  works_with: 'works with',
  reports_to: 'reports to',
  manages: 'manages',
  owns: 'owns',
  customer_of: 'is a customer of',
  sponsors: 'sponsors',
  blocked_by: 'is blocked by',
  depends_on: 'depends on',
  part_of: 'is part of',
  related: 'is related to'
}
const kindText = (k: string, label: string): string => label || KIND_TEXT[k] || k.replace(/_/g, ' ')
const edgeColor = (e: Edge): string =>
  e.relation ? (KIND_COLOR[e.relation.kind] ?? '#9aa8ff') : '#5b6488'
const key = (e: Edge): string => `${e.a}|${e.b}`

/** Places every star in space: linked stars pull together, all stars push apart. Same input, same picture. */
function layout(g: Graph): Map<string, [number, number, number]> {
  const pos = g.nodes.map((n) => ({
    id: n.id,
    p: [
      (hash01(n.id, 1) - 0.5) * 10,
      (hash01(n.id, 2) - 0.5) * 6,
      (hash01(n.id, 3) - 0.5) * 10
    ] as [number, number, number]
  }))
  const at = new Map<string, [number, number, number]>(pos.map((o) => [o.id, o.p]))
  for (let step = 0; step < 260; step++) {
    const f = new Map(pos.map((o) => [o.id, [0, 0, 0] as [number, number, number]]))
    for (let i = 0; i < pos.length; i++)
      for (let j = i + 1; j < pos.length; j++) {
        const a = pos[i].p
        const b = pos[j].p
        const d = [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
        const l = Math.hypot(d[0], d[1], d[2]) || 0.01
        const push = 9 / (l * l)
        for (let k = 0; k < 3; k++) {
          f.get(pos[i].id)![k] += (d[k] / l) * push
          f.get(pos[j].id)![k] -= (d[k] / l) * push
        }
      }
    for (const e of g.edges) {
      const a = at.get(e.a)
      const b = at.get(e.b)
      if (!a || !b) continue
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const l = Math.hypot(d[0], d[1], d[2]) || 0.01
      const want = 3.6 - Math.min(e.support, 8) * 0.25
      const pull = (l - want) * 0.06
      for (let k = 0; k < 3; k++) {
        f.get(e.a)![k] += (d[k] / l) * pull
        f.get(e.b)![k] -= (d[k] / l) * pull
      }
    }
    for (const o of pos)
      for (let k = 0; k < 3; k++) {
        const force = f.get(o.id)![k] - o.p[k] * 0.02
        o.p[k] += Math.max(-0.4, Math.min(0.4, force)) * (1 - step / 330)
      }
  }
  return at
}

function Star({
  node,
  position,
  lit,
  dim,
  selected,
  onPick
}: {
  node: Node
  position: [number, number, number]
  lit: number
  dim: boolean
  selected: boolean
  onPick: () => void
}): React.JSX.Element {
  const color = COLOR[node.category] ?? '#9aa8ff'
  const r = 0.22 + Math.min(node.notes, 30) * 0.03
  const big = node.category === 'customer' || node.category === 'project'
  const tex = useMemo(() => labelTexture(node.name, 40, '#e8ecff'), [node.name])
  useEffect(() => () => tex.dispose(), [tex])
  const halo = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (halo.current)
      halo.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 1.6 + position[0]) * 0.06)
  })
  return (
    <group position={position}>
      <mesh
        onClick={(e) => {
          e.stopPropagation()
          onPick()
        }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <sphereGeometry args={[r, 24, 24]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={dim ? 0.25 : 1.2 + lit * 1.6}
          toneMapped={false}
          transparent
          opacity={dim ? 0.35 : 1}
        />
      </mesh>
      {/* A glow around customers and projects, like a nebula. */}
      <group ref={halo}>
        {(big || selected) && (
          <mesh>
            <sphereGeometry args={[r * (big ? 3 : 1.7), 20, 20]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={selected ? 0.22 : 0.09}
              depthWrite={false}
            />
          </mesh>
        )}
      </group>
      <Billboard position={[0, r + 0.42, 0]}>
        <mesh>
          <planeGeometry args={[2.2, (2.2 * 96) / 512]} />
          <meshBasicMaterial
            map={tex}
            transparent
            toneMapped={false}
            depthWrite={false}
            opacity={dim ? 0.4 : 1}
          />
        </mesh>
      </Billboard>
    </group>
  )
}

function Link({
  edge,
  a,
  b,
  lit,
  visible,
  selected,
  onPick
}: {
  edge: Edge
  a: [number, number, number]
  b: [number, number, number]
  lit: number
  visible: boolean
  selected: boolean
  onPick: () => void
}): React.JSX.Element | null {
  if (!visible) return null
  const proposed = edge.relation?.status === 'proposed'
  const color = edgeColor(edge)
  const mid: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
  return (
    <group>
      <Line
        points={[a, b]}
        color={color}
        lineWidth={selected ? 3.5 : 1 + Math.min(edge.support, 8) * 0.25 + lit * 1.6}
        transparent
        opacity={0.35 + lit * 0.65}
        dashed={proposed || !edge.relation}
        dashSize={0.2}
        gapSize={0.14}
        toneMapped={false}
      />
      {/* A bead on the line to click: a question mark's worth of attention when it still needs you. */}
      <mesh
        position={mid}
        onClick={(e) => {
          e.stopPropagation()
          onPick()
        }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <sphereGeometry args={[proposed ? 0.2 : 0.13, 14, 14]} />
        <meshStandardMaterial
          color={proposed ? '#ffffff' : color}
          emissive={proposed ? '#ffd166' : color}
          emissiveIntensity={proposed ? 2 : 0.9}
          toneMapped={false}
        />
      </mesh>
    </group>
  )
}

function Spin({ on, children }: { on: boolean; children: React.ReactNode }): React.JSX.Element {
  const g = useRef<Group>(null)
  useFrame((_, dt) => {
    if (on && g.current) g.current.rotation.y += dt * 0.05
  })
  return <group ref={g}>{children}</group>
}

function Scene({
  graph,
  at,
  quality,
  onQuality,
  selection,
  setSelection,
  spin
}: {
  graph: Graph
  at: number
  quality: Quality
  onQuality: (q: Quality) => void
  selection: { kind: 'node' | 'edge'; id: string } | null
  setSelection: (s: { kind: 'node' | 'edge'; id: string } | null) => void
  spin: boolean
}): React.JSX.Element {
  const places = useMemo(() => layout(graph), [graph])
  // How "lit" each line is at the chosen date: seen within the last 30 days before it = bright.
  const state = useMemo(() => {
    const m = new Map<string, { visible: boolean; lit: number }>()
    for (const e of graph.edges) {
      const upto = e.dates.map((d) => Date.parse(d)).filter((t) => t <= at + DAY)
      const last = upto.length ? Math.max(...upto) : null
      m.set(key(e), {
        visible: last !== null || !!e.relation,
        lit: last === null ? 0 : Math.max(0, 1 - (at - last) / (45 * DAY))
      })
    }
    return m
  }, [graph, at])
  const active = useMemo(() => {
    const s = new Map<string, number>()
    for (const e of graph.edges) {
      const st = state.get(key(e))!
      if (!st.visible) continue
      s.set(e.a, Math.max(s.get(e.a) ?? 0, st.lit))
      s.set(e.b, Math.max(s.get(e.b) ?? 0, st.lit))
    }
    return s
  }, [graph, state])
  return (
    <>
      <color attach="background" args={['#05060f']} />
      <ambientLight intensity={0.5} />
      <pointLight position={[0, 8, 6]} intensity={40} />
      <Stars radius={90} depth={40} count={quality === 'high' ? 2500 : 800} factor={3.5} fade />
      <Spin on={spin && !selection}>
        {graph.edges.map((e) => {
          const a = places.get(e.a)
          const b = places.get(e.b)
          if (!a || !b) return null
          const st = state.get(key(e))!
          return (
            <Link
              key={key(e)}
              edge={e}
              a={a}
              b={b}
              lit={st.lit}
              visible={st.visible}
              selected={selection?.kind === 'edge' && selection.id === key(e)}
              onPick={() => setSelection({ kind: 'edge', id: key(e) })}
            />
          )
        })}
        {graph.nodes.map((n) => {
          const p = places.get(n.id)
          if (!p) return null
          return (
            <Star
              key={n.id}
              node={n}
              position={p}
              lit={active.get(n.id) ?? 0}
              dim={!active.has(n.id)}
              selected={selection?.kind === 'node' && selection.id === n.id}
              onPick={() => setSelection({ kind: 'node', id: n.id })}
            />
          )
        })}
      </Spin>
      <OrbitControls enableDamping makeDefault minDistance={4} maxDistance={40} />
      {quality === 'high' && (
        <EffectComposer>
          <Bloom intensity={0.9} luminanceThreshold={0.8} luminanceSmoothing={0.2} mipmapBlur />
        </EffectComposer>
      )}
      <PerformanceMonitor onDecline={() => onQuality('low')} />
    </>
  )
}

const TYPES = [
  'works_with',
  'reports_to',
  'manages',
  'owns',
  'customer_of',
  'sponsors',
  'blocked_by',
  'depends_on',
  'part_of',
  'related'
]

function RelationCard({
  graph,
  edge,
  onDecide,
  onClose,
  onOpenEntity
}: {
  graph: Graph
  edge: Edge
  onDecide: (d: {
    decision: 'confirm' | 'reject'
    kind?: string
    label?: string
    dir?: 'ab' | 'ba' | 'both'
  }) => void
  onClose: () => void
  onOpenEntity: (id: string) => void
}): React.JSX.Element {
  const na = graph.nodes.find((n) => n.id === edge.a)!
  const nb = graph.nodes.find((n) => n.id === edge.b)!
  const r = edge.relation
  const [kind, setKind] = useState(r?.kind ?? 'related')
  const [dir, setDir] = useState<'ab' | 'ba' | 'both'>(r?.dir ?? 'both')
  const [subject, object] = dir === 'ba' ? [nb, na] : [na, nb]
  const changed = kind !== (r?.kind ?? 'related') || dir !== (r?.dir ?? 'both')
  const btn =
    'rounded-full border border-white/25 px-3 py-1 text-xs font-semibold hover:bg-white/10'
  return (
    <aside
      className="absolute bottom-3 left-3 w-80 rounded-2xl border border-white/20 bg-black/70 p-3 text-sm text-white backdrop-blur"
      data-testid="relation-card"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">
          <button
            className="underline decoration-white/30 hover:decoration-white"
            onClick={() => onOpenEntity(subject.id)}
          >
            {subject.name}
          </button>{' '}
          <span className="text-white/70">{dir === 'both' && kind !== 'related' ? 'and' : ''}</span>{' '}
          <span style={{ color: KIND_COLOR[kind] ?? '#9aa8ff' }}>
            {dir === 'both' && kind === 'works_with' ? 'work together' : kindText(kind, '')}
          </span>{' '}
          <button
            className="underline decoration-white/30 hover:decoration-white"
            onClick={() => onOpenEntity(object.id)}
          >
            {object.name}
          </button>
        </p>
        <button aria-label="Close" className="text-white/60 hover:text-white" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="mt-1 text-xs text-white/60">
        Together in {edge.support} notes and insights
        {r?.status === 'proposed' && ` · AI guess (${Math.round(r.confidence * 100)}% sure)`}
        {r?.status === 'confirmed' && ' · confirmed by you'}
      </p>
      {r?.evidence && (
        <p className="mt-2 rounded-lg bg-white/10 p-2 text-xs italic text-white/80">
          “{r.evidence}”
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <select
          aria-label="Relationship type"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="rounded-lg border border-white/25 bg-black/60 px-2 py-1"
        >
          {(TYPES.includes(kind) ? TYPES : [kind, ...TYPES]).map((t) => (
            <option key={t} value={t}>
              {kindText(t, '')}
            </option>
          ))}
        </select>
        <button
          className={btn}
          title="Swap who is who"
          onClick={() => setDir(dir === 'ab' ? 'ba' : dir === 'ba' ? 'ab' : 'ab')}
        >
          ⇄
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          data-testid="relation-confirm"
          className={`${btn} bg-sky-500/40`}
          onClick={() => onDecide({ decision: 'confirm', kind, dir })}
        >
          {changed ? 'Save change' : r?.status === 'confirmed' ? 'Keep' : 'Yes, that is right'}
        </button>
        <button
          data-testid="relation-reject"
          className={btn}
          onClick={() => onDecide({ decision: 'reject' })}
        >
          Not a relationship
        </button>
      </div>
    </aside>
  )
}

/** The relationship constellation: people, customers and projects as stars, joined by what they mean to each other. */
export default function Constellation({
  onOpenEntity,
  onFlash
}: {
  onOpenEntity: (id: string) => void
  onFlash: (m: string) => void
}): React.JSX.Element {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [quality, setQuality] = useState<Quality>(
    () => (localStorage.getItem(KEY) as Quality | null) ?? 'high'
  )
  const [selection, setSelection] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null)
  const [at, setAt] = useState<number | null>(null) // null = today
  const [play, setPlay] = useState(false)
  const [spin, setSpin] = useState(true)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    void window.api.invoke('relations:graph').then((r) => r.ok && setGraph(r.data))
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const from = graph?.from ? Date.parse(graph.from) : null
  const [to] = useState(() => Date.now())
  const shown = at ?? to
  useEffect(() => {
    if (!play || from === null) return
    const t = setInterval(() => {
      setAt((cur) => {
        const next = (cur ?? from) + Math.max(DAY, (to - from) / 120)
        if (next >= to) {
          setPlay(false)
          return null
        }
        return next
      })
    }, 80)
    return () => clearInterval(t)
  }, [play, from, to])

  const find = async (): Promise<void> => {
    setBusy(true)
    const r = await window.api.invoke('relations:analyze')
    setBusy(false)
    onFlash(r.ok ? r.data.message : 'Could not look for relationships.')
    load()
  }
  const decide = async (
    e: Edge,
    d: Parameters<typeof RelationCard>[0]['onDecide'] extends (x: infer D) => void ? D : never
  ): Promise<void> => {
    await window.api.invoke('relations:decide', { a: e.a, b: e.b, ...d })
    onFlash(
      d.decision === 'confirm' ? 'Saved. I will use this next time.' : 'Removed from the picture.'
    )
    setSelection(null)
    load()
  }

  const edge =
    selection?.kind === 'edge' ? graph?.edges.find((e) => key(e) === selection.id) : undefined
  const node =
    selection?.kind === 'node' ? graph?.nodes.find((n) => n.id === selection.id) : undefined
  const btn =
    'rounded-full border border-white/25 bg-black/40 px-3 py-1 font-semibold backdrop-blur hover:bg-black/60'
  const empty = graph && graph.nodes.length === 0

  return (
    <div
      className="relative h-full min-h-[360px] overflow-hidden rounded-2xl"
      data-testid="relations-world"
    >
      <Canvas
        dpr={quality === 'high' ? [1, 1.75] : 1}
        camera={{ position: [0, 4, 15], fov: 50 }}
        gl={{ antialias: quality === 'high', powerPreference: 'high-performance' }}
        onPointerMissed={() => setSelection(null)}
      >
        {graph && (
          <Scene
            graph={graph}
            at={shown}
            quality={quality}
            onQuality={(q) => {
              setQuality(q)
              localStorage.setItem(KEY, q)
            }}
            selection={selection}
            setSelection={setSelection}
            spin={spin}
          />
        )}
      </Canvas>
      <div className="pointer-events-none absolute inset-x-0 top-12 flex items-start justify-between gap-2 p-3 text-xs text-white/80">
        <p className="rounded-xl bg-black/40 px-3 py-2 backdrop-blur">
          {empty
            ? 'No relationships yet. Once people and customers show up together in a few notes, they appear here.'
            : graph?.proposed
              ? `${graph.proposed} to check: click a glowing white bead to say what it is.`
              : 'Click a star or a line. Lines get brighter the more recently they were seen.'}
        </p>
        <div className="pointer-events-auto flex gap-1.5">
          <button className={btn} onClick={() => setSpin((s) => !s)} aria-pressed={spin}>
            {spin ? 'Stop turning' : 'Turn slowly'}
          </button>
          <button
            className={btn}
            data-testid="relations-find"
            disabled={busy}
            onClick={() => void find()}
          >
            {busy ? 'Looking…' : 'Find relationships'}
          </button>
        </div>
      </div>
      {from !== null && (
        <div className="absolute inset-x-3 bottom-3 ml-auto flex w-[min(34rem,calc(100%-22rem))] items-center gap-2 rounded-full border border-white/20 bg-black/60 px-3 py-1.5 text-xs text-white backdrop-blur">
          <button
            aria-label={play ? 'Pause' : 'Play the history'}
            className="font-semibold"
            onClick={() => {
              if (!play) setAt(from)
              setPlay((p) => !p)
            }}
          >
            {play ? '❚❚' : '▶'}
          </button>
          <input
            aria-label="Time"
            type="range"
            className="min-w-0 flex-1"
            min={from}
            max={to}
            value={shown}
            onChange={(e) => {
              setPlay(false)
              setAt(Number(e.target.value) >= to - DAY ? null : Number(e.target.value))
            }}
          />
          <span className="w-20 text-right tabular-nums">
            {at === null
              ? 'Today'
              : new Date(at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
          </span>
        </div>
      )}
      {edge && graph && (
        <RelationCard
          key={key(edge)}
          graph={graph}
          edge={edge}
          onDecide={(d) => void decide(edge, d)}
          onClose={() => setSelection(null)}
          onOpenEntity={onOpenEntity}
        />
      )}
      {node && graph && (
        <aside
          className="absolute bottom-3 left-3 w-72 rounded-2xl border border-white/20 bg-black/70 p-3 text-sm text-white backdrop-blur"
          data-testid="star-card"
        >
          <div className="flex items-start justify-between">
            <p className="font-semibold">{node.name}</p>
            <button
              aria-label="Close"
              className="text-white/60 hover:text-white"
              onClick={() => setSelection(null)}
            >
              ×
            </button>
          </div>
          <p className="text-xs text-white/60">
            {node.category} · in {node.notes} notes
            {node.lastSeen ? ` · last ${node.lastSeen}` : ''}
          </p>
          <ul className="mt-2 max-h-28 space-y-0.5 overflow-auto text-xs">
            {graph.edges
              .filter(
                (e) => (e.a === node.id || e.b === node.id) && e.relation?.status !== 'rejected'
              )
              .map((e) => {
                const other = graph.nodes.find((n) => n.id === (e.a === node.id ? e.b : e.a))
                return (
                  <li key={key(e)}>
                    <button
                      className="hover:underline"
                      onClick={() => setSelection({ kind: 'edge', id: key(e) })}
                    >
                      {e.relation ? kindText(e.relation.kind, '') : 'seen with'} {other?.name}
                    </button>
                  </li>
                )
              })}
          </ul>
          <button className={`${btn} mt-2 text-xs`} onClick={() => onOpenEntity(node.id)}>
            Open {node.name}
          </button>
        </aside>
      )}
    </div>
  )
}
