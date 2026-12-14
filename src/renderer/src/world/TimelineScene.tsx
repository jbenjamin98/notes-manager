import { useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sparkles, useGLTF } from '@react-three/drei'
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  type Group,
  type Mesh,
  type ShaderMaterial
} from 'three'
import Avatar from './Avatar'
import { MODELS } from './assets'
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
  float a1 = exp(-pow((v - s1) * 6.0, 2.0));
  float a2 = exp(-pow((v - s2) * 7.0, 2.0));
  float a3 = exp(-pow((v - s3) * 8.0, 2.0));
  float haze = exp(-pow((v - 0.5) * 2.6, 2.0));
  vec3 g = vec3(0.25, 1.0, 0.6);
  vec3 b = vec3(0.3, 0.6, 1.0);
  vec3 p = vec3(0.75, 0.4, 1.0);
  vec3 col = g * a1 + b * a2 + p * a3 + uColor * haze * 0.35;
  // Brightness breathes slowly along the ribbon; the ends fade out softly.
  float pulse = 0.75 + 0.25 * sin(along * 0.2 - uTime * 0.9);
  float ends = smoothstep(0.0, uFade, vUv.x) * smoothstep(1.0, 1.0 - uFade, vUv.x);
  float edge = smoothstep(0.0, 0.18, v) * smoothstep(1.0, 0.82, v);
  // Tiny sparkles that twinkle.
  vec2 cell = floor(vec2(along * 2.2, v * 7.0));
  float tw = step(0.965, hash(cell)) * (0.5 + 0.5 * sin(uTime * 3.0 + hash(cell + 3.0) * 6.28));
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

/** An offshoot leaves the path and curls away from the camera in an S, like a tributary. */
const branchAt = (bx: number, side: number, len: number): ((t: number) => P2) => {
  const z0 = pathZ(bx)
  return (t) => [
    bx + side * (t * len * 0.85 + Math.sin(t * Math.PI) * 0.4),
    z0 - 0.8 - t * len * 0.4 - Math.sin(t * Math.PI * 1.4) * 0.9
  ]
}
const sample = (f: (t: number) => P2, n = 24): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => f(i / n))

const TIME_MODEL = {
  note: 'tl-note',
  meeting: 'tl-meeting',
  task: 'tl-task',
  done: 'tl-done',
  insight: 'tl-insight'
} as const
/** Visual size (half-extent of the model's unit box) per kind. */
const TIME_SIZE = { note: 0.5, meeting: 0.7, task: 0.5, done: 0.48, insight: 0.45 }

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
  const gltf = useGLTF(
    MODELS[TIME_MODEL[event.kind as keyof typeof TIME_MODEL] ?? 'tl-note'],
    false
  )
  const geo = useMemo(() => {
    let m: BufferGeometry | null = null
    gltf.scene.traverse((o) => {
      if (!m && (o as Mesh).isMesh) m = (o as Mesh).geometry
    })
    return m as BufferGeometry | null
  }, [gltf])
  const size = TIME_SIZE[event.kind as keyof typeof TIME_SIZE] ?? 0.4
  useFrame(({ clock }) => {
    if (!g.current) return
    const t = clock.elapsedTime
    g.current.position.y = 0.75 + Math.sin(t * 1.3 + position[0] * 2) * 0.09
    g.current.rotation.y = Math.sin(t * 0.6 + position[0]) * 0.5
  })
  return (
    <group position={[position[0], 0, position[2]]}>
      <group
        ref={g}
        scale={(picked ? 1.45 : 1) * size}
        onClick={(e) => {
          e.stopPropagation()
          onPick()
        }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <mesh geometry={geo ?? undefined}>
          <meshStandardMaterial
            color={color}
            emissive={color}
            emissiveIntensity={picked ? 0.8 : 0.28}
            roughness={0.35}
            metalness={0.2}
            toneMapped={false}
          />
        </mesh>
      </group>
      {/* a soft pool of light under it */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <circleGeometry args={[0.55, 24]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.22}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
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
    // The camera rides along beside the avatar.
    const c = controls as unknown as {
      target: { x: number; lerp: (v: unknown, k: number) => void }
    } | null
    if (c) {
      const prev = c.target.x
      const nx = prev + (s.x - prev) * (1 - Math.exp(-4 * dt))
      const tz = (c.target as unknown as { z: number }).z
      const nz = tz + (pathZ(s.x) - tz) * (1 - Math.exp(-4 * dt))
      camera.position.x += nx - prev
      camera.position.z += nz - tz
      c.target.x = nx
      ;(c.target as unknown as { z: number }).z = nz
    }
  })

  const todayX = xOf(now)
  return (
    <>
      <CameraStart
        pos={[0, 5.2, 12]}
        target={[0, 1.2, -1]}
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
        <Aurora position={[0, 15, -50]} width={170} height={26} />
        <Sparkles
          count={160}
          scale={[44, 7, 26]}
          position={[0, 3.2, -3]}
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
              const shown = list.slice(0, 6)
              // Fan out: alternate sides, each a bit further along the path.
              const side = idx % 2 === 0 ? 1 : -1
              const bx = mo.x + (idx - (kinds.length - 1) / 2) * 2.6
              const len = 3 + shown.length * 1.7
              const curve = branchAt(bx, side, len)
              return (
                <group key={kd}>
                  <Ribbon pts={sample(curve)} width={0.9} taper={0.7} color={KIND[kd].color} />
                  {shown.map((e, i) => {
                    const [x, z] = curve((i + 1) / (shown.length + 0.6))
                    return (
                      <Thing
                        key={e.id}
                        event={e}
                        position={[x, 0, z]}
                        picked={picked === e.id}
                        onPick={() => onPick(e)}
                      />
                    )
                  })}
                  {list.length > shown.length && (
                    <Tag
                      text={`+${list.length - shown.length}`}
                      position={[curve(1)[0], 0.5, curve(1)[1]]}
                      width={1.0}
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
