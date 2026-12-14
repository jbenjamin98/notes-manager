import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { AdditiveBlending, CatmullRomCurve3, DoubleSide, Vector3, type Group } from 'three'
import { LOOK } from './look'
import type { WorldItem } from './types'

const hover = {
  onPointerOver: () => (document.body.style.cursor = 'pointer'),
  onPointerOut: () => (document.body.style.cursor = '')
}

function Tag({ text, y }: { text: string; y: number }): React.JSX.Element {
  return (
    <Html position={[0, y, 0]} center zIndexRange={[0, 0]}>
      <span className="pointer-events-none rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap text-white/90">
        {text}
      </span>
    </Html>
  )
}

/** A stone podium with a glowing open book: the way into the library. */
export function Podium({
  position,
  onClick
}: {
  position: [number, number, number]
  onClick: () => void
}): React.JSX.Element {
  const book = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (book.current) book.current.position.y = 1.55 + Math.sin(clock.elapsedTime * 1.4) * 0.06
  })
  return (
    <group
      position={position}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      {...hover}
    >
      <mesh position={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.7, 0.8, 0.24, 24]} />
        <meshStandardMaterial color="#6d7390" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.32, 0.42, 1.0, 20]} />
        <meshStandardMaterial color="#8a90ad" roughness={0.85} />
      </mesh>
      <mesh position={[0, 1.25, 0]} rotation={[-0.35, 0, 0]}>
        <boxGeometry args={[1.1, 0.12, 0.8]} />
        <meshStandardMaterial color="#9aa0bd" roughness={0.8} />
      </mesh>
      <group ref={book} position={[0, 1.55, 0]} rotation={[-0.35, 0, 0]}>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.26, 0, 0]} rotation={[0, 0, s * -0.12]}>
            <boxGeometry args={[0.5, 0.05, 0.64]} />
            <meshStandardMaterial
              color="#fff3cf"
              emissive="#ffd98a"
              emissiveIntensity={1.4}
              toneMapped={false}
            />
          </mesh>
        ))}
        <mesh position={[0, -0.03, 0]}>
          <boxGeometry args={[0.06, 0.07, 0.68]} />
          <meshStandardMaterial color="#7b2d26" />
        </mesh>
        <pointLight color="#ffd98a" intensity={3} distance={4} />
      </group>
      <Tag text="Library" y={2.3} />
    </group>
  )
}

/** A little plinth with a glowing path on it: the way into the timeline. */
export function TimelineDiorama({
  position,
  onClick
}: {
  position: [number, number, number]
  onClick: () => void
}): React.JSX.Element {
  const curve = useMemo(
    () =>
      new CatmullRomCurve3([
        new Vector3(-0.8, 0.5, 0.2),
        new Vector3(-0.3, 0.52, -0.25),
        new Vector3(0.2, 0.5, 0.25),
        new Vector3(0.8, 0.54, -0.15)
      ]),
    []
  )
  const orbs = useRef<Group>(null)
  useFrame(({ clock }) => {
    const g = orbs.current
    if (!g) return
    g.children.forEach((c, i) => {
      const p = curve.getPoint(((clock.elapsedTime * 0.12 + i / 3) % 1) as number)
      c.position.set(p.x, p.y + 0.14, p.z)
    })
  })
  return (
    <group
      position={position}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      {...hover}
    >
      <mesh position={[0, 0.2, 0]}>
        <cylinderGeometry args={[1.1, 1.2, 0.4, 28]} />
        <meshStandardMaterial color="#2a3158" roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh>
        <tubeGeometry args={[curve, 40, 0.07, 8, false]} />
        <meshStandardMaterial
          color="#5ef0c0"
          emissive="#5ef0c0"
          emissiveIntensity={2}
          toneMapped={false}
        />
      </mesh>
      <group ref={orbs}>
        {['#ffd166', '#c792ff', '#6ec6ff'].map((c) => (
          <mesh key={c}>
            <sphereGeometry args={[0.09, 10, 10]} />
            <meshBasicMaterial color={c} toneMapped={false} />
          </mesh>
        ))}
      </group>
      <Tag text="Timeline" y={1.5} />
    </group>
  )
}

const AURORA_VERT = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uPhase;
void main() {
  vUv = uv;
  vec3 p = position;
  float k = uv.x * 6.2831;
  // The whole curtain sways in depth, and its lower hem ripples.
  p.z += sin(k * 1.3 + uTime * 0.18 + uPhase) * 9.0 + sin(k * 3.7 - uTime * 0.31 + uPhase * 2.0) * 3.0;
  p.y += (1.0 - uv.y) * (sin(k * 5.0 + uTime * 0.45 + uPhase) * 2.2 + sin(k * 11.0 - uTime * 0.7) * 0.8);
  p.x += sin(uv.y * 3.0 + uTime * 0.2 + uPhase) * 2.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`
const AURORA_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uPhase;
uniform float uHot;
void main() {
  float x = vUv.x;
  // Vertical rays that drift sideways and swell and fade like real curtains.
  float r1 = 0.5 + 0.5 * sin(x * 140.0 + sin(x * 17.0 + uTime * 0.35 + uPhase) * 4.0 + uTime * 0.6);
  float r2 = 0.5 + 0.5 * sin(x * 63.0 - uTime * 0.45 + sin(x * 9.0 + uPhase) * 3.0);
  float r3 = 0.5 + 0.5 * sin(x * 21.0 + uTime * 0.2 + uPhase * 3.0);
  float rays = pow(r1, 1.6) * 0.55 + r2 * 0.3 + 0.15;
  float swell = 0.55 + 0.45 * sin(x * 6.0 + uTime * 0.25 + uPhase * 2.0) * r3;
  // Brightest at the hem, thinning upward.
  float hem = smoothstep(0.0, 0.07, vUv.y);
  float up = pow(1.0 - vUv.y, 1.9);
  float a = hem * up * rays * swell;
  vec3 low = vec3(0.12, 1.0, 0.55);
  vec3 mid = vec3(0.20, 0.85, 0.85);
  vec3 high = vec3(0.70, 0.32, 0.95);
  vec3 col = mix(mix(low, mid, smoothstep(0.0, 0.35, vUv.y)), high, smoothstep(0.35, 1.0, vUv.y));
  col += vec3(0.5, 0.25, 0.1) * smoothstep(0.0, 0.04, 0.04 - vUv.y) * 0.4;
  gl_FragColor = vec4(col * (1.1 + uHot * 0.7), a * (0.85 + uHot * 0.4));
}`

function Curtain({
  width,
  height,
  phase,
  position,
  hot
}: {
  width: number
  height: number
  phase: number
  position: [number, number, number]
  hot: React.RefObject<number>
}): React.JSX.Element {
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uPhase: { value: phase }, uHot: { value: 0 } }),
    [phase]
  )
  useFrame(({ clock }) => {
    uniforms.uTime.value = clock.elapsedTime
    uniforms.uHot.value += ((hot.current ?? 0) - uniforms.uHot.value) * 0.1
  })
  return (
    <mesh position={position} renderOrder={-1}>
      <planeGeometry args={[width, height, 220, 24]} />
      <shaderMaterial
        vertexShader={AURORA_VERT}
        fragmentShader={AURORA_FRAG}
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

/** A real aurora: three layered curtains of light, rippling at the hem, rayed and slowly drifting. Click to open the timeline. */
export function Aurora({
  position,
  width = 150,
  height = 34,
  onClick
}: {
  position: [number, number, number]
  width?: number
  height?: number
  onClick?: () => void
}): React.JSX.Element {
  const hot = useRef(0)
  return (
    <group
      position={position}
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation()
              onClick()
            }
          : undefined
      }
      onPointerOver={
        onClick
          ? () => {
              document.body.style.cursor = 'pointer'
              hot.current = 1
            }
          : undefined
      }
      onPointerOut={
        onClick
          ? () => {
              document.body.style.cursor = ''
              hot.current = 0
            }
          : undefined
      }
    >
      <Curtain width={width} height={height} phase={0} position={[0, 0, 0]} hot={hot} />
      <Curtain
        width={width * 0.8}
        height={height * 0.8}
        phase={2.1}
        position={[6, -1, 14]}
        hot={hot}
      />
      <Curtain
        width={width * 0.65}
        height={height * 0.7}
        phase={4.3}
        position={[-8, -2, 28]}
        hot={hot}
      />
      {onClick && (
        <Html position={[0, height * 0.35, 0]} center zIndexRange={[0, 0]}>
          <span className="pointer-events-none rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap text-emerald-200">
            ✦ Timeline
          </span>
        </Html>
      )}
    </group>
  )
}

/** The Action Center's items as letters drifting around the mailbox; click one to read it. */
export function Letters({
  items,
  center,
  onOpen
}: {
  items: WorldItem[]
  center: [number, number, number]
  onOpen: (id: string) => void
}): React.JSX.Element {
  const g = useRef<Group>(null)
  const shown = items.slice(0, 10)
  useFrame(({ clock }) => {
    const grp = g.current
    if (!grp) return
    const t = clock.elapsedTime
    grp.children.forEach((c, i) => {
      const a = t * 0.25 + (i / Math.max(1, shown.length)) * Math.PI * 2
      c.position.set(
        Math.cos(a) * 1.7,
        1.6 + Math.sin(t * 1.3 + i) * 0.12 + (i % 3) * 0.28,
        Math.sin(a) * 1.7
      )
      c.rotation.set(0.2, -a, Math.sin(t + i) * 0.15)
    })
  })
  return (
    <group ref={g} position={center}>
      {shown.map((it) => (
        <group
          key={it.id}
          onClick={(e) => {
            e.stopPropagation()
            onOpen(it.id)
          }}
          {...hover}
        >
          <mesh>
            <boxGeometry args={[0.62, 0.04, 0.42]} />
            <meshStandardMaterial
              color="#f7f1e0"
              emissive="#f7f1e0"
              emissiveIntensity={0.5}
              toneMapped={false}
            />
          </mesh>
          {/* the flap, and a seal in the colour of what it is about */}
          <mesh position={[0, 0.025, -0.08]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.31, 0.2, 3]} />
            <meshStandardMaterial color="#e5dcc3" />
          </mesh>
          <mesh position={[0, 0.05, 0.02]}>
            <sphereGeometry args={[0.07, 10, 10]} />
            <meshStandardMaterial
              color={LOOK[it.kind].color}
              emissive={LOOK[it.kind].color}
              emissiveIntensity={it.urgent ? 3 : 1.6}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  )
}
