import { useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { AdditiveBlending, Color, DoubleSide, type Group } from 'three'
import Avatar from './Avatar'
import { labelTexture } from './cardTexture'
import { CameraStart } from './common'
import { newMotion, type Motion } from './motion'
import { Aurora } from './props'
import { KIND, KINDS, type TimeEvent } from './timelineData'

const DAY = 86_400_000
/** World units per day along the walkway. */
const PER_DAY = 0.55
const WALK = 1.4
const RUN = 3.6

const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const GLOW_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uColor;
uniform vec2 uTiles;
void main() {
  vec2 g = fract(vUv * uTiles);
  float line = 1.0 - smoothstep(0.0, 0.07, min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y)));
  float flow = sin(vUv.x * uTiles.x * 0.4 - uTime * 1.4) * 0.5 + 0.5;
  float edge = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
  vec3 a = vec3(0.24, 1.0, 0.69);
  vec3 b = vec3(0.45, 0.55, 1.0);
  vec3 col = mix(mix(a, b, vUv.x * 0.5 + 0.2 * sin(uTime * 0.3)), uColor, 0.35);
  float alpha = (0.28 + 0.22 * flow) * edge + line * 0.5 * edge;
  gl_FragColor = vec4(col * (0.9 + line * 1.2), alpha);
}`

/** A strip of glowing aurora to walk on: tiled like a museum floor, with light drifting along it. */
function GlowStrip({
  from,
  length,
  width,
  z = 0,
  alongZ = false,
  dir = 1,
  color = '#ffffff'
}: {
  from: number
  length: number
  width: number
  z?: number
  alongZ?: boolean
  dir?: number
  color?: string
}): React.JSX.Element {
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new Color(color) },
      uTiles: { value: [Math.max(1, length / 1.1), Math.max(1, width / 1.1)] as [number, number] }
    }),
    [color, length, width]
  )
  useFrame(({ clock }) => {
    uniforms.uTime.value = clock.elapsedTime
  })
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, alongZ ? Math.PI / 2 : 0]}
      position={alongZ ? [from, 0.02, z + (dir * length) / 2] : [from + length / 2, 0.02, z]}
    >
      <planeGeometry args={[length, width]} />
      <shaderMaterial
        vertexShader={GLOW_VERT}
        fragmentShader={GLOW_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
        side={DoubleSide}
        toneMapped={false}
      />
    </mesh>
  )
}

function Thing({
  event,
  position,
  picked,
  onPick
}: {
  event: TimeEvent
  position: [number, number, number]
  picked: boolean
  onPick: () => void
}): React.JSX.Element {
  const g = useRef<Group>(null)
  const color = KIND[event.kind].color
  useFrame(({ clock }) => {
    if (!g.current) return
    const t = clock.elapsedTime
    g.current.position.y = 0.8 + Math.sin(t * 1.3 + position[0]) * 0.1
    g.current.rotation.y = t * 0.7 + position[0]
  })
  const geo =
    event.kind === 'note' ? (
      <boxGeometry args={[0.22, 0.42, 0.34]} />
    ) : event.kind === 'meeting' ? (
      <sphereGeometry args={[0.24, 16, 16]} />
    ) : event.kind === 'task' ? (
      <torusGeometry args={[0.22, 0.07, 10, 24]} />
    ) : event.kind === 'done' ? (
      <octahedronGeometry args={[0.28, 0]} />
    ) : (
      <icosahedronGeometry args={[0.24, 0]} />
    )
  return (
    <group position={[position[0], 0, position[2]]}>
      <group
        ref={g}
        scale={picked ? 1.5 : 1}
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
            color={color}
            emissive={color}
            emissiveIntensity={picked ? 3 : 1.6}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  )
}

function Tag({
  text,
  position,
  width = 3,
  color = '#dfe6ff'
}: {
  text: string
  position: [number, number, number]
  width?: number
  color?: string
}): React.JSX.Element {
  const tex = useMemo(() => labelTexture(text, 48, color), [text, color])
  return (
    <mesh position={position} rotation={[-0.5, 0, 0]}>
      <planeGeometry args={[width, (width * 96) / 512]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

/** The timeline: an aurora walkway through time with the avatar on it, and offshoots for what was made. */
export default function TimelineScene({
  events,
  frac,
  onFrac,
  picked,
  onPick,
  keys
}: {
  events: TimeEvent[]
  /** Where the avatar is heading along the walkway, 0 (the start) to 1 (today). */
  frac: number
  onFrac: (f: number) => void
  picked: string | null
  onPick: (e: TimeEvent) => void
  /** Arrow keys held (-1, 0, 1) and whether Shift (run) is held. */
  keys: React.RefObject<{ dir: number; run: boolean }>
}): React.JSX.Element {
  const [now] = useState(() => Date.now())
  const start = useMemo(() => Math.min(events[0]?.at ?? now, now - 60 * DAY), [events, now])
  const days = Math.max(60, (now - start) / DAY + 7)
  const L = days * PER_DAY
  const xOf = (at: number): number => ((at - start) / DAY) * PER_DAY

  // Month by month: what was made, one branch per kind, items in date order outward.
  const months = useMemo(() => {
    const m = new Map<string, TimeEvent[]>()
    for (const e of events) {
      const d = new Date(e.at)
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      m.set(k, [...(m.get(k) ?? []), e])
    }
    return [...m.entries()].map(([k, list]) => {
      const [y, mo] = k.split('-').map(Number)
      const mid = new Date(y, mo - 1, 15).getTime()
      return {
        key: k,
        label: new Date(y, mo - 1, 1).toLocaleDateString(undefined, {
          month: 'short',
          year: 'numeric'
        }),
        x: xOf(mid),
        list
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, start])

  const motion = useRef<Motion>(newMotion())
  const body = useRef<Group>(null)
  const st = useRef({ x: frac * L, heading: 0, target: frac * L })
  const { camera, controls } = useThree()

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const s = st.current
    const m = motion.current
    const k = keys.current
    if (k.dir !== 0) {
      // Held arrow keys carry the target along; the slider follows.
      const sp = k.run ? RUN : WALK
      const next = Math.max(0, Math.min(L, s.target + k.dir * (sp * 1.4) * dt))
      s.target = next
      onFrac(next / L)
    } else s.target = frac * L
    const dx = s.target - s.x
    const far = Math.abs(dx) > 7
    const moving = Math.abs(dx) > 0.12
    const running = (far || k.run) && moving
    if (moving) {
      const sp = running ? RUN : WALK
      s.x += Math.sign(dx) * Math.min(Math.abs(dx), sp * dt)
      const want = dx > 0 ? Math.PI / 2 : -Math.PI / 2
      let d = ((want - s.heading + Math.PI) % (Math.PI * 2)) - Math.PI
      if (d < -Math.PI) d += Math.PI * 2
      s.heading += d * (1 - Math.exp(-9 * dt))
    } else {
      s.heading += (0 - s.heading) * (1 - Math.exp(-3 * dt))
    }
    m.walk += ((moving ? 1 : 0) - m.walk) * (1 - Math.exp(-8 * dt))
    m.run += ((running ? 1 : 0) - m.run) * (1 - Math.exp(-6 * dt))
    if (body.current) {
      body.current.position.set(s.x, 0, 0)
      body.current.rotation.y = s.heading
    }
    // The camera rides along beside the avatar.
    const c = controls as unknown as {
      target: { x: number; lerp: (v: unknown, k: number) => void }
    } | null
    if (c) {
      const prev = c.target.x
      const nx = prev + (s.x - prev) * (1 - Math.exp(-4 * dt))
      camera.position.x += nx - prev
      c.target.x = nx
    }
  })

  const todayX = xOf(now)
  return (
    <>
      <CameraStart
        pos={[0, 4.8, 11]}
        target={[0, 1.3, 0]}
        min={4}
        max={26}
        maxPolar={Math.PI / 2.1}
      />
      <color attach="background" args={['#03040b']} />
      <fog attach="fog" args={['#03040b', 20, 70]} />
      <ambientLight intensity={0.6} color="#9fb4ff" />
      <directionalLight position={[4, 9, 7]} intensity={1.2} color="#e0e6ff" />
      <Aurora position={[L / 2, 22, -36]} width={Math.max(160, L + 80)} height={24} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[L / 2, -0.05, 0]}>
        <planeGeometry args={[L + 120, 120]} />
        <meshStandardMaterial color="#070a18" roughness={1} />
      </mesh>
      {/* the walkway through time */}
      <GlowStrip from={-4} length={L + 8} width={3.4} />
      <Tag text="The beginning" position={[0, 0.5, 2.6]} />
      <Tag text="Today" position={[todayX, 0.5, 2.6]} color="#ffe9b0" />
      {/* months, with offshoots for each kind of thing made */}
      {months.map((mo) => {
        const kinds = KINDS.filter((kd) => mo.list.some((e) => e.kind === kd))
        return (
          <group key={mo.key}>
            <Tag text={mo.label} position={[mo.x, 0.5, -2.4]} width={2.6} color="#9fb4ff" />
            {kinds.map((kd, idx) => {
              const list = mo.list.filter((e) => e.kind === kd)
              const shown = list.slice(0, 8)
              const dir = idx % 2 === 0 ? 1 : -1
              const bx = mo.x + (idx - (kinds.length - 1) / 2) * 2.3
              const len = 1.2 + shown.length * 1.05
              return (
                <group key={kd}>
                  <GlowStrip
                    from={bx}
                    z={dir * 1.7}
                    length={len}
                    width={1.0}
                    alongZ
                    dir={dir}
                    color={KIND[kd].color}
                  />
                  {shown.map((e, i) => (
                    <Thing
                      key={e.id}
                      event={e}
                      position={[bx, 0, dir * (2.4 + i * 1.05)]}
                      picked={picked === e.id}
                      onPick={() => onPick(e)}
                    />
                  ))}
                  {list.length > shown.length && (
                    <Tag
                      text={`+${list.length - shown.length}`}
                      position={[bx, 0.5, dir * (2.4 + shown.length * 1.05)]}
                      width={1.2}
                      color={KIND[kd].color}
                    />
                  )}
                </group>
              )
            })}
          </group>
        )
      })}
      <group ref={body}>
        <Avatar motion={motion} />
      </group>
    </>
  )
}
