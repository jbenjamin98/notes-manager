import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Billboard, Html } from '@react-three/drei'
import { AdditiveBlending, CanvasTexture, DoubleSide, SRGBColorSpace, type Group } from 'three'
import { LOOK } from './look'
import type { WorldItem } from './types'

// Drawn on an open cylinder around the viewer, so there is no edge to turn past. Every wave uses a
// whole number of cycles around the ring, which keeps the join invisible.
const AURORA_VERT = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uPhase;
void main() {
  vUv = uv;
  vec3 p = position;
  float a = uv.x * 6.2831853;
  // The curtain sways in and out, and its lower hem ripples.
  float sway = sin(a * 4.0 + uTime * 0.18 + uPhase) * 8.0 + sin(a * 11.0 - uTime * 0.31 + uPhase * 2.0) * 3.0;
  p.xz *= 1.0 + sway / length(p.xz);
  p.y += (1.0 - uv.y) * (sin(a * 17.0 + uTime * 0.45 + uPhase) * 2.4 + sin(a * 37.0 - uTime * 0.7) * 0.9);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`
const AURORA_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uPhase;
void main() {
  float a0 = vUv.x * 6.2831853;
  // Vertical rays that drift sideways and swell and fade like real curtains.
  float r1 = 0.5 + 0.5 * sin(a0 * 75.0 + sin(a0 * 9.0 + uTime * 0.35 + uPhase) * 4.0 + uTime * 0.6);
  float r2 = 0.5 + 0.5 * sin(a0 * 34.0 - uTime * 0.45 + sin(a0 * 5.0 + uPhase) * 3.0);
  float r3 = 0.5 + 0.5 * sin(a0 * 11.0 + uTime * 0.2 + uPhase * 3.0);
  float rays = pow(max(r1, 0.0), 1.6) * 0.55 + r2 * 0.3 + 0.15;
  float swell = 0.55 + 0.45 * sin(a0 * 3.0 + uTime * 0.25 + uPhase * 2.0) * r3;
  // Brightest at the hem, thinning upward.
  float hem = smoothstep(0.0, 0.07, vUv.y);
  float up = pow(max(1.0 - vUv.y, 0.0), 1.9);
  float a = hem * up * rays * swell;
  vec3 low = vec3(0.12, 1.0, 0.55);
  vec3 mid = vec3(0.20, 0.85, 0.85);
  vec3 high = vec3(0.70, 0.32, 0.95);
  vec3 col = mix(mix(low, mid, smoothstep(0.0, 0.35, vUv.y)), high, smoothstep(0.35, 1.0, vUv.y));
  col += vec3(0.5, 0.25, 0.1) * smoothstep(0.0, 0.04, 0.04 - vUv.y) * 0.4;
  gl_FragColor = vec4(col * 1.1, a * 0.85);
}`

function Curtain({
  radius,
  height,
  phase,
  y
}: {
  radius: number
  height: number
  phase: number
  y: number
}): React.JSX.Element {
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPhase: { value: phase } }), [phase])
  useFrame(({ clock }) => {
    uniforms.uTime.value = clock.elapsedTime
  })
  return (
    <mesh position={[0, y, 0]} rotation={[0, phase, 0]} renderOrder={-1} frustumCulled={false}>
      <cylinderGeometry args={[radius, radius, height, 720, 24, true]} />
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

/** A real aurora: three layered curtains of light all around, rippling at the hem and slowly drifting. */
export function Aurora({
  position,
  radius,
  height
}: {
  position: [number, number, number]
  radius: number
  height: number
}): React.JSX.Element {
  return (
    <group position={position}>
      <Curtain radius={radius} height={height} phase={0} y={0} />
      <Curtain radius={radius - 9} height={height * 0.8} phase={2.1} y={-1} />
      <Curtain radius={radius - 17} height={height * 0.7} phase={4.3} y={-2} />
    </group>
  )
}

const SHOWN = 5

/** An envelope with a wax seal in the colour of what it is about. */
function envelopeTexture(color: string, urgent: boolean): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 176
  const g = c.getContext('2d')!
  // Paper kept below the bloom threshold, so it does not glare.
  g.beginPath()
  g.roundRect(6, 6, 244, 164, 14)
  g.fillStyle = '#d8ccae'
  g.fill()
  g.lineWidth = 4
  g.strokeStyle = '#8d7a52'
  g.stroke()
  g.beginPath()
  g.moveTo(10, 164)
  g.lineTo(104, 92)
  g.moveTo(246, 164)
  g.lineTo(152, 92)
  g.stroke()
  g.beginPath()
  g.moveTo(10, 14)
  g.lineTo(128, 108)
  g.lineTo(246, 14)
  g.closePath()
  g.fillStyle = '#c9ba95'
  g.fill()
  g.stroke()
  g.beginPath()
  g.arc(128, 100, 27, 0, Math.PI * 2)
  g.fillStyle = color
  g.fill()
  g.lineWidth = 5
  g.strokeStyle = 'rgba(0,0,0,0.3)'
  g.stroke()
  if (urgent) {
    g.fillStyle = '#20130a'
    g.font = '800 38px system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('!', 128, 102)
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function Envelope({
  item,
  at,
  index,
  onOpen
}: {
  item: WorldItem
  at: [number, number]
  index: number
  onOpen: (id: string) => void
}): React.JSX.Element {
  const g = useRef<Group>(null)
  const [over, setOver] = useState(false)
  const tex = useMemo(
    () => envelopeTexture(LOOK[item.kind].color, item.urgent),
    [item.kind, item.urgent]
  )
  useEffect(() => () => tex.dispose(), [tex])
  useFrame(({ clock }) => {
    if (g.current) g.current.position.y = at[1] + Math.sin(clock.elapsedTime * 1.2 + index) * 0.06
  })
  return (
    <group
      ref={g}
      position={[at[0], at[1], 0]}
      rotation={[0, 0, -at[0] * 0.09]}
      scale={over ? 1.18 : 1}
      onClick={(e) => {
        e.stopPropagation()
        onOpen(item.id)
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        setOver(true)
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        setOver(false)
        document.body.style.cursor = ''
      }}
    >
      <mesh>
        <planeGeometry args={[0.6, 0.41]} />
        <meshBasicMaterial map={tex} transparent toneMapped={false} />
      </mesh>
      {over && (
        <Html position={[0, 0.42, 0]} center zIndexRange={[5, 5]}>
          <div className="pointer-events-none w-52 rounded-xl border border-white/20 bg-black/85 px-2.5 py-1.5 text-[11px] leading-snug text-white shadow-xl">
            <span className="block font-semibold" style={{ color: LOOK[item.kind].color }}>
              {LOOK[item.kind].label}
            </span>
            <span className="line-clamp-3">{item.text}</span>
          </div>
        </Html>
      )}
    </group>
  )
}

/** The Action Center's items as letters fanned out above the mailbox; click one to read it. */
export function Letters({
  items,
  center,
  onOpen
}: {
  items: WorldItem[]
  center: [number, number, number]
  onOpen: (id: string) => void
}): React.JSX.Element {
  const shown = items.slice(0, SHOWN)
  const mid = (shown.length - 1) / 2
  return (
    <group position={center}>
      {/* turns as a whole to face you, so the fan never collapses edge-on */}
      <Billboard position={[0, 3.15, 0]}>
        {shown.map((it, i) => (
          <Envelope
            key={it.id}
            item={it}
            index={i}
            at={[(i - mid) * 0.68, -((i - mid) ** 2) * 0.07]}
            onOpen={onOpen}
          />
        ))}
        {items.length > shown.length && (
          <Html position={[(mid + 1) * 0.68, -0.3, 0]} center zIndexRange={[0, 0]}>
            <span className="pointer-events-none rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-white/90">
              +{items.length - shown.length}
            </span>
          </Html>
        )}
      </Billboard>
    </group>
  )
}
