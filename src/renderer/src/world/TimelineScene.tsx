import { useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Billboard, Html, Line, Sparkles, useGLTF } from '@react-three/drei'
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  MathUtils,
  Vector3,
  type Group,
  type Mesh,
  type ShaderMaterial
} from 'three'
import Avatar from './Avatar'
import { MODELS } from './assets'
import { firstGeometry } from './helpers'
import { labelTexture } from './cardTexture'
import { CameraStart } from './common'
import { newMotion, type Motion } from './motion'
import { Aurora } from './props'
import { KIND, KINDS, type EventKind, type TimeEvent } from './timelineData'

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
uniform float uLen;
uniform float uFade;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float along = vUv.x * uLen;
  float v = vUv.y;
  // A few strands of light that weave across the ribbon and drift along it, like aurora on the ground.
  float s1 = 0.5 + 0.22 * sin(along * 0.33 - uTime * 0.7) + 0.08 * sin(along * 0.9 + uTime);
  float s2 = 0.5 + 0.25 * sin(along * 0.27 + 2.0 + uTime * 0.55) + 0.07 * sin(along * 0.7 - uTime * 1.2);
  float s3 = 0.5 + 0.2 * sin(along * 0.4 + 4.0 - uTime * 0.45);
  float d1 = (v - s1) * 6.0;
  float a1 = exp(-d1 * d1);
  float d2 = (v - s2) * 7.0;
  float a2 = exp(-d2 * d2);
  float d3 = (v - s3) * 8.0;
  float a3 = exp(-d3 * d3);
  float dh = (v - 0.5) * 2.6;
  float haze = exp(-dh * dh);
  vec3 g = vec3(0.25, 1.0, 0.6);
  vec3 b = vec3(0.3, 0.6, 1.0);
  vec3 p = vec3(0.75, 0.4, 1.0);
  vec3 col = g * a1 + b * a2 + p * a3 + uColor * haze * 0.35;
  // Brightness breathes slowly along the ribbon; the ends fade out softly.
  float pulse = 0.75 + 0.25 * sin(along * 0.2 - uTime * 0.9);
  float ends = smoothstep(0.0, uFade, vUv.x) * smoothstep(1.0, 1.0 - uFade, vUv.x);
  float edge = smoothstep(0.0, 0.18, v) * smoothstep(1.0, 0.82, v);
  // Tiny sparkles that twinkle.
  vec2 cp = vec2(along * 1.1, v * 7.0);
  vec2 cell = floor(cp);
  vec2 jit = vec2(hash(cell + 7.0), hash(cell + 11.0)) * 0.6 + 0.2;
  float tw = step(0.93, hash(cell)) * (0.5 + 0.5 * sin(uTime * 3.0 + hash(cell + 3.0) * 6.28));
  tw *= smoothstep(0.09, 0.0, distance(fract(cp), jit));
  float k = (a1 + a2 + a3 + haze * 0.3) * pulse * edge * ends;
  gl_FragColor = vec4(col * pulse * edge * ends * 0.8 + vec3(tw) * edge * ends * 0.8, clamp(k + tw * edge * ends, 0.0, 1.0));
}`

/** The path wanders gently side to side as it goes through time. */
const pathZ = (x: number): number => Math.sin(x * 0.045) * 5 + Math.sin(x * 0.11 + 1) * 1.5

type P2 = [number, number]

/** A flowing ribbon of light along a list of [x, z] points; it can taper towards the end. */
function Ribbon({
  pts,
  width,
  taper = 0,
  color = '#ffffff',
  fade = 0.12
}: {
  pts: P2[]
  width: number
  taper?: number
  color?: string
  fade?: number
}): React.JSX.Element {
  const ref = useRef<Mesh>(null)
  useFrame(({ clock }) => {
    const m = ref.current?.material as ShaderMaterial | undefined
    if (m?.uniforms?.uTime) m.uniforms.uTime.value = clock.elapsedTime
  })
  const { geo, len } = useMemo(() => {
    const pos: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    let len = 0
    const n = pts.length - 1
    for (let i = 0; i <= n; i++) {
      const a = pts[Math.max(0, i - 1)]
      const b = pts[Math.min(n, i + 1)]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const l = Math.hypot(dx, dz) || 1
      const nx = -dz / l
      const nz = dx / l
      if (i > 0) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
      const w = (width / 2) * (1 - taper * (i / n))
      pos.push(
        pts[i][0] - nx * w,
        0.03,
        pts[i][1] - nz * w,
        pts[i][0] + nx * w,
        0.03,
        pts[i][1] + nz * w
      )
      uv.push(i / n, 0, i / n, 1)
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    return { geo: g, len }
  }, [pts, width, taper])
  return (
    <mesh ref={ref} geometry={geo} frustumCulled={false}>
      <shaderMaterial
        vertexShader={GLOW_VERT}
        fragmentShader={GLOW_FRAG}
        uniforms={{
          uTime: { value: 0 },
          uColor: { value: new Color(color) },
          uLen: { value: len },
          uFade: { value: fade }
        }}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
        side={DoubleSide}
        toneMapped={false}
      />
    </mesh>
  )
}

/** The main walkway, sampled along its curve. */
const mainPts = (from: number, to: number): P2[] => {
  const n = Math.max(2, Math.ceil((to - from) / 0.8))
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / n
    return [x, pathZ(x)] as P2
  })
}

/** Every marker is the same star, tinted by what kind of thing it stands for. */
const STAR_SIZE = 0.5

/** How far behind the path the stars hang (their line drops this far to meet it). */
const PATH_GAP = 2.4

/** One marker per kind of thing in a month: it floats beside the path; hover for a summary. */
function Marker({
  kind,
  events,
  position,
  picked,
  avatar,
  onPick
}: {
  kind: EventKind
  events: TimeEvent[]
  position: [number, number, number]
  picked: boolean
  avatar: React.RefObject<{ x: number }>
  onPick: () => void
}): React.JSX.Element {
  const g = useRef<Group>(null)
  const out = useRef<Group>(null)
  const [hover, setHover] = useState(false)
  const color = KIND[kind].color
  const gltf = useGLTF(MODELS['star-4'], false)
  const geo = useMemo(() => firstGeometry(gltf.scene), [gltf])
  useFrame(({ clock }) => {
    if (!g.current) return
    const t = clock.elapsedTime
    g.current.position.y = 3.7 + Math.sin(t * 1.3 + position[0] * 2) * 0.12
    g.current.rotation.y = t * 0.6 + position[0]
    // Stay clear of the character: shrink away while it walks underneath.
    const d = Math.abs(position[0] - avatar.current.x)
    const k = Math.min(1, Math.max(0, (d - 1) / 2.2))
    out.current?.scale.setScalar(0.25 + 0.75 * k)
  })
  const shown = events.slice(-5).reverse()
  const { stem, stemColors } = useMemo(() => {
    const c = new Color(color)
    const pts: [number, number, number][] = []
    const cols: [number, number, number][] = []
    for (let i = 0; i <= 14; i++) {
      const t = i / 14
      // From the path (in front) rising in a gentle curve to the star.
      pts.push([Math.sin(t * Math.PI * 2) * 0.12, 0.06 + t * 3.3, PATH_GAP * (1 - t) ** 1.6])
      const f = 0.25 + 0.75 * (1 - t) ** 0.7
      cols.push([c.r * f, c.g * f, c.b * f])
    }
    return { stem: pts, stemColors: cols }
  }, [color])
  const badge = useMemo(() => labelTexture(`${events.length}`, 80, color), [events.length, color])
  return (
    <group ref={out} position={[position[0], 0, position[2]]}>
      <group
        ref={g}
        scale={(hover || picked ? 1.35 : 1) * STAR_SIZE}
        onClick={(e) => {
          e.stopPropagation()
          onPick()
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          setHover(true)
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          setHover(false)
          document.body.style.cursor = ''
        }}
      >
        <mesh geometry={geo ?? undefined}>
          <meshStandardMaterial
            color={color}
            emissive={color}
            emissiveIntensity={hover || picked ? 0.8 : 0.3}
            roughness={0.35}
            metalness={0.2}
            toneMapped={false}
          />
        </mesh>
      </group>
      {/* a line of light rising from the aurora walkway up to the star */}
      <Line
        points={stem}
        vertexColors={stemColors}
        lineWidth={1.6}
        transparent
        blending={AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, PATH_GAP]}>
        <circleGeometry args={[0.22, 20]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.7}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {events.length > 1 && (
        <Billboard position={[0, 4.75, 0]}>
          <mesh>
            <planeGeometry args={[1.5, (1.5 * 96) / 512]} />
            <meshBasicMaterial map={badge} transparent toneMapped={false} depthWrite={false} />
          </mesh>
        </Billboard>
      )}
      {hover && (
        <Html position={[0, 5.0, 0]} center zIndexRange={[20, 10]}>
          <div className="pointer-events-none w-56 rounded-xl border border-white/20 bg-black/80 p-2 text-xs text-white shadow-xl">
            <div className="mb-1 font-semibold" style={{ color }}>
              {events.length} {KIND[kind].name.toLowerCase()}
            </div>
            <ul className="space-y-0.5 text-white/85">
              {shown.map((e) => (
                <li key={e.id} className="truncate">
                  {new Date(e.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{' '}
                  · {e.label}
                </li>
              ))}
            </ul>
            {events.length > shown.length && (
              <div className="mt-1 text-white/50">+{events.length - shown.length} more</div>
            )}
          </div>
        </Html>
      )}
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
  const sky = useRef<Group>(null)
  const st = useRef({ x: frac * L, heading: 0, target: frac * L })
  const { camera, controls } = useThree()
  const [from] = useState(() => ({ x: frac * L, z: pathZ(frac * L) }))
  const ride = useRef({ ...from })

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
      body.current.position.set(s.x, 0, pathZ(s.x))
      sky.current?.position.set(s.x, 0, pathZ(s.x))
      body.current.rotation.y =
        s.heading - (moving ? Math.sign(dx) : 0) * (pathZ(s.x + 0.5) - pathZ(s.x - 0.5))
    }
    // The camera rides along beside the avatar. It moves by steps, so your own pan is kept.
    const c = controls as unknown as { target: Vector3 } | null
    if (c) {
      const ease = 1 - Math.exp(-4 * dt)
      const r = ride.current
      const stepX = (s.x - r.x) * ease
      const stepZ = (pathZ(s.x) - r.z) * ease
      r.x += stepX
      r.z += stepZ
      c.target.x += stepX
      c.target.z += stepZ
      camera.position.x += stepX
      camera.position.z += stepZ
      // Only so far from the avatar.
      const backX = MathUtils.clamp(c.target.x - r.x, -8, 8) - (c.target.x - r.x)
      const backY = MathUtils.clamp(c.target.y, 0, 6) - c.target.y
      const backZ = MathUtils.clamp(c.target.z - r.z, -6, 6) - (c.target.z - r.z)
      c.target.x += backX
      c.target.y += backY
      c.target.z += backZ
      camera.position.x += backX
      camera.position.y += backY
      camera.position.z += backZ
    }
  })

  const todayX = xOf(now)
  return (
    <>
      <CameraStart
        pos={[from.x, 5.2, from.z + 13]}
        target={[from.x, 1.2, from.z]}
        min={4}
        max={26}
        maxPolar={Math.PI / 2.1}
      />
      <color attach="background" args={['#03040b']} />
      <fog attach="fog" args={['#03040b', 20, 70]} />
      <ambientLight intensity={0.6} color="#9fb4ff" />
      <directionalLight position={[4, 9, 7]} intensity={1.2} color="#e0e6ff" />
      {/* the sky and drifting lights travel with the avatar */}
      <group ref={sky}>
        <Aurora position={[0, 19, 0]} radius={74} height={30} />
        <Sparkles
          count={160}
          scale={[44, 7, 14]}
          position={[0, 3.2, -8]}
          size={3.2}
          speed={0.35}
          opacity={0.8}
          color="#a8ffe4"
        />
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[L / 2, -0.05, 0]}>
        <planeGeometry args={[L + 120, 120]} />
        <meshStandardMaterial color="#070a18" roughness={1} />
      </mesh>
      {/* the walkway through time */}
      <Ribbon pts={mainPts(-4, L + 4)} width={7} color="#7fe8c8" fade={0.05} />
      <Ribbon pts={mainPts(-4, L + 4)} width={3.4} />
      <Tag text="The beginning" position={[0, 0.5, pathZ(0) + 2.4]} />
      <Tag text="Today" position={[todayX, 0.5, pathZ(todayX) + 3.6]} color="#ffe9b0" />
      {/* months, with a curling offshoot for each kind of thing made */}
      {months.map((mo) => {
        const kinds = KINDS.filter((kd) => mo.list.some((e) => e.kind === kd))
        return (
          <group key={mo.key}>
            <Tag
              text={mo.label}
              position={[mo.x, 0.5, pathZ(mo.x) + 2.4]}
              width={2.6}
              color="#9fb4ff"
            />
            {kinds.map((kd, idx) => {
              const list = mo.list.filter((e) => e.kind === kd)
              const bx = mo.x + (idx - (kinds.length - 1) / 2) * 2.2
              return (
                <Marker
                  key={kd}
                  kind={kd}
                  events={list}
                  position={[bx, 0, pathZ(bx) - PATH_GAP]}
                  picked={list.some((e) => e.id === picked)}
                  avatar={st}
                  onPick={() => onPick(list[list.length - 1])}
                />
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
