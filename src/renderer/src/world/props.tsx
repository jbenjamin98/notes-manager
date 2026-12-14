import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import {
  AdditiveBlending,
  CatmullRomCurve3,
  DoubleSide,
  Vector3,
  type Group,
  type ShaderMaterial
} from 'three'
import { LOOK } from './look'
import type { WorldItem } from './types'

const hover = {
  onPointerOver: () => (document.body.style.cursor = 'pointer'),
  onPointerOut: () => (document.body.style.cursor = '')
}

function Tag({ text, y }: { text: string; y: number }): React.JSX.Element {
  return (
    <Html position={[0, y, 0]} center zIndexRange={[5, 0]}>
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
void main() {
  vUv = uv;
  vec3 p = position;
  p.y += sin(uv.x * 9.0 + uTime * 0.5) * 1.2 + sin(uv.x * 23.0 - uTime * 0.8) * 0.4;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`
const AURORA_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uHot;
void main() {
  float band = sin(vUv.x * 40.0 + uTime * 0.9 + sin(vUv.x * 7.0 + uTime * 0.3) * 2.0) * 0.5 + 0.5;
  float fade = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  vec3 a = vec3(0.24, 1.0, 0.69);
  vec3 b = vec3(0.30, 0.55, 1.0);
  vec3 c = vec3(0.75, 0.40, 1.0);
  vec3 col = mix(mix(a, b, vUv.x + sin(uTime * 0.2) * 0.2), c, vUv.y);
  gl_FragColor = vec4(col * (0.8 + band * 0.8 + uHot * 0.6), fade * (0.25 + band * 0.4 + uHot * 0.25));
}`

/** A curtain of aurora across the night sky. Clicking it opens the timeline. */
export function Aurora({
  position,
  width = 130,
  height = 22,
  onClick
}: {
  position: [number, number, number]
  width?: number
  height?: number
  onClick?: () => void
}): React.JSX.Element {
  const mat = useRef<ShaderMaterial>(null)
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uHot: { value: 0 } }), [])
  useFrame(({ clock }) => {
    uniforms.uTime.value = clock.elapsedTime
  })
  return (
    <group position={position}>
      <mesh
        rotation={[0, 0, 0]}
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
                uniforms.uHot.value = 1
              }
            : undefined
        }
        onPointerOut={
          onClick
            ? () => {
                document.body.style.cursor = ''
                uniforms.uHot.value = 0
              }
            : undefined
        }
      >
        <planeGeometry args={[width, height, 120, 8]} />
        <shaderMaterial
          ref={mat}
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
      {onClick && (
        <Html position={[0, height * 0.7, 0]} center zIndexRange={[5, 0]}>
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
