import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Billboard, Line } from '@react-three/drei'
import {
  AdditiveBlending,
  CanvasTexture,
  ExtrudeGeometry,
  Shape,
  SRGBColorSpace,
  type BufferGeometry,
  type Group
} from 'three'
import type { RelationGraph } from '@shared/contract'
import { labelTexture } from './cardTexture'
import type { ConstellationState } from './constellationData'
import { hash01 } from './look'

type Graph = RelationGraph
type Edge = Graph['edges'][number]
type Node = Graph['nodes'][number]
const DAY = 86_400_000
/** Same colours and spike counts as the 2D connections chart, so a star means the same thing in both. */
const COLOR: Record<string, string> = {
  person: '#6db4ff',
  customer: '#ff9a6b',
  system: '#52e3ab',
  project: '#b9b5ff',
  place: '#ffd35e',
  topic: '#b4bcdf',
  event: '#b4bcdf'
}
const SPIKES: Record<string, number> = {
  person: 4,
  customer: 5,
  project: 6,
  system: 8,
  place: 3,
  topic: 0,
  event: 0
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
  e.relation ? (KIND_COLOR[e.relation.kind] ?? '#9aa8ff') : '#6b7498'
const key = (e: Edge): string => `${e.a}|${e.b}`

/** How far apart things sit: generous, so the sky above the island never feels crowded. */
const SPREAD = 15

/** Places every star in space: linked stars pull together, all stars push apart. Same input, same picture. */
function layout(g: Graph): Map<string, [number, number, number]> {
  const pos = g.nodes.map((n) => ({
    id: n.id,
    p: [
      (hash01(n.id, 1) - 0.5) * SPREAD * 2,
      (hash01(n.id, 2) - 0.5) * SPREAD,
      (hash01(n.id, 3) - 0.5) * SPREAD * 2
    ] as [number, number, number]
  }))
  const at = new Map<string, [number, number, number]>(pos.map((o) => [o.id, o.p]))
  for (let step = 0; step < 300; step++) {
    const f = new Map(pos.map((o) => [o.id, [0, 0, 0] as [number, number, number]]))
    for (let i = 0; i < pos.length; i++)
      for (let j = i + 1; j < pos.length; j++) {
        const a = pos[i].p
        const b = pos[j].p
        const d = [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
        const l = Math.hypot(d[0], d[1], d[2]) || 0.01
        const push = 38 / (l * l)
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
      const want = 7 - Math.min(e.support, 8) * 0.35
      const pull = (l - want) * 0.05
      for (let k = 0; k < 3; k++) {
        f.get(e.a)![k] += (d[k] / l) * pull
        f.get(e.b)![k] -= (d[k] / l) * pull
      }
    }
    for (const o of pos)
      for (let k = 0; k < 3; k++) {
        const force = f.get(o.id)![k] - o.p[k] * 0.012
        o.p[k] += Math.max(-0.6, Math.min(0.6, force)) * (1 - step / 380)
      }
  }
  return at
}

let haloTex: CanvasTexture | null = null
/** A soft round glow, drawn once and shared by every star. */
function halo(): CanvasTexture {
  if (haloTex) return haloTex
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,255,255,0.9)')
  grad.addColorStop(0.25, 'rgba(255,255,255,0.35)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  haloTex = new CanvasTexture(c)
  haloTex.colorSpace = SRGBColorSpace
  return haloTex
}

/** A solid n-pointed star (a few spikes make a long sharp sparkle, many make a round one). */
function starGeometry(n: number): BufferGeometry {
  const inner = n <= 4 ? 0.34 : n <= 6 ? 0.46 : 0.58
  const sh = new Shape()
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2
    const r = i % 2 === 0 ? 1 : inner
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (i === 0) sh.moveTo(x, y)
    else sh.lineTo(x, y)
  }
  sh.closePath()
  const g = new ExtrudeGeometry(sh, {
    depth: 0.5,
    bevelEnabled: true,
    bevelThickness: 0.2,
    bevelSize: 0.1,
    bevelSegments: 3
  })
  g.center()
  return g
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
  const color = COLOR[node.category] ?? COLOR.topic
  const spikes = SPIKES[node.category] ?? 0
  const r = 0.55 + Math.min(node.notes, 30) * 0.045
  const geo = useMemo(() => (spikes ? starGeometry(spikes) : null), [spikes])
  const tex = useMemo(() => labelTexture(node.name, 40, '#e8ecff'), [node.name])
  useEffect(() => () => tex.dispose(), [tex])
  const body = useRef<Group>(null)
  const glow = useRef<Group>(null)
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    if (body.current) {
      body.current.rotation.y += dt * (0.4 + hash01(node.id, 9) * 0.5)
      body.current.position.y = Math.sin(t * 0.8 + position[0]) * 0.18
    }
    if (glow.current) glow.current.scale.setScalar(1 + Math.sin(t * 1.6 + position[2]) * 0.07)
  })
  const mat = (
    <meshStandardMaterial
      color={color}
      emissive={color}
      emissiveIntensity={dim ? 0.3 : 1.3 + lit * 1.8}
      toneMapped={false}
      roughness={0.3}
      transparent
      opacity={dim ? 0.4 : 1}
    />
  )
  return (
    <group position={position}>
      <group ref={body}>
        <mesh
          scale={r}
          geometry={geo ?? undefined}
          onClick={(e) => {
            e.stopPropagation()
            onPick()
          }}
          onPointerOver={() => (document.body.style.cursor = 'pointer')}
          onPointerOut={() => (document.body.style.cursor = '')}
        >
          {!geo && <icosahedronGeometry args={[0.8, 1]} />}
          {mat}
        </mesh>
      </group>
      <group ref={glow}>
        <Billboard>
          <mesh scale={r * (selected ? 7 : 5)}>
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial
              map={halo()}
              color={color}
              transparent
              opacity={dim ? 0.12 : 0.35 + lit * 0.4}
              blending={AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </Billboard>
      </group>
      <Billboard position={[0, r + 1.1, 0]}>
        <mesh>
          <planeGeometry args={[3.4, (3.4 * 96) / 512]} />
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
        dashSize={0.4}
        gapSize={0.28}
        toneMapped={false}
      />
      {/* A bead on the line to click: white and bright while it still needs your say-so. */}
      <mesh
        position={mid}
        onClick={(e) => {
          e.stopPropagation()
          onPick()
        }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <sphereGeometry args={[proposed ? 0.4 : 0.26, 14, 14]} />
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

/** The stars and lines themselves: a group to place wherever the scene wants the sky. */
export function ConstellationField({
  state,
  position,
  scale = 1
}: {
  state: ConstellationState
  position: [number, number, number]
  scale?: number
}): React.JSX.Element | null {
  const { graph, selection, setSelection } = state
  const shown = state.at ?? state.to
  const places = useMemo(() => (graph ? layout(graph) : new Map()), [graph])
  // How "lit" each line is at the chosen date: seen within the 45 days before it = bright.
  const lines = useMemo(() => {
    const m = new Map<string, { visible: boolean; lit: number }>()
    for (const e of graph?.edges ?? []) {
      const upto = e.dates.map((d) => Date.parse(d)).filter((t) => t <= shown + DAY)
      const last = upto.length ? Math.max(...upto) : null
      m.set(key(e), {
        visible: last !== null || !!e.relation,
        lit: last === null ? 0 : Math.max(0, 1 - (shown - last) / (45 * DAY))
      })
    }
    return m
  }, [graph, shown])
  const active = useMemo(() => {
    const s = new Map<string, number>()
    for (const e of graph?.edges ?? []) {
      const st = lines.get(key(e))!
      if (!st.visible) continue
      s.set(e.a, Math.max(s.get(e.a) ?? 0, st.lit))
      s.set(e.b, Math.max(s.get(e.b) ?? 0, st.lit))
    }
    return s
  }, [graph, lines])
  if (!graph) return null
  return (
    <group position={position} scale={scale}>
      {graph.edges.map((e) => {
        const a = places.get(e.a)
        const b = places.get(e.b)
        if (!a || !b) return null
        const st = lines.get(key(e))!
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
    </group>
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

/** The constellation's controls and cards: time slider, "find relationships", and what was clicked. */
export function ConstellationPanel({
  state,
  onOpenEntity,
  showControls
}: {
  state: ConstellationState
  onOpenEntity: (id: string) => void
  /** The slider and button show while you are looking at the stars. */
  showControls: boolean
}): React.JSX.Element {
  const { graph, selection, setSelection, at, setAt, play, setPlay, from, to, busy } = state
  const shown = at ?? to
  const edge =
    selection?.kind === 'edge' ? graph?.edges.find((e) => key(e) === selection.id) : undefined
  const node =
    selection?.kind === 'node' ? graph?.nodes.find((n) => n.id === selection.id) : undefined
  const btn =
    'rounded-full border border-white/25 bg-black/40 px-3 py-1 text-xs font-semibold backdrop-blur hover:bg-black/60'
  const empty = graph && graph.nodes.length === 0
  return (
    <>
      {showControls && (
        <>
          <div className="absolute top-16 left-1/2 flex w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 items-center justify-between gap-2 text-xs text-white/80">
            <p className="rounded-xl bg-black/40 px-3 py-2 backdrop-blur">
              {empty
                ? 'No relationships yet. Once people and customers show up together in a few notes, they appear here.'
                : graph?.proposed
                  ? `${graph.proposed} to check: click a glowing white bead to say what it is.`
                  : 'Click a star or a line. Lines get brighter the more recently they were seen.'}
            </p>
            <button
              className={btn}
              data-testid="relations-find"
              disabled={busy}
              onClick={() => void state.find()}
            >
              {busy ? 'Looking…' : 'Find relationships'}
            </button>
          </div>
          {from !== null && (
            <div className="absolute inset-x-0 bottom-4 mx-auto flex w-[min(34rem,calc(100%-2rem))] items-center gap-2 rounded-full border border-white/20 bg-black/60 px-3 py-1.5 text-xs text-white backdrop-blur">
              <button
                aria-label={play ? 'Pause' : 'Play the history'}
                className="font-semibold"
                onClick={() => {
                  if (!play) setAt(from)
                  setPlay(!play)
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
        </>
      )}
      {edge && graph && (
        <RelationCard
          key={key(edge)}
          graph={graph}
          edge={edge}
          onDecide={(d) => void state.decide(edge, d)}
          onClose={() => setSelection(null)}
          onOpenEntity={onOpenEntity}
        />
      )}
      {node && graph && (
        <aside
          className="absolute bottom-4 left-4 w-72 rounded-2xl border border-white/20 bg-black/70 p-3 text-sm text-white backdrop-blur"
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
          <button className={`${btn} mt-2`} onClick={() => onOpenEntity(node.id)}>
            Open {node.name}
          </button>
        </aside>
      )}
    </>
  )
}
