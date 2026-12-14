import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html, PerformanceMonitor, Stars, useGLTF, useProgress } from '@react-three/drei'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { Box3, MathUtils, Vector3, type Group } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { MODELS } from './assets'
import { Ground } from './ground'
import { fit, ISLAND_WIDTH, type Goal } from './helpers'
import { hash01 } from './look'
import type { Quality } from './types'

const grounds = new WeakMap<object, Ground>()

export function Island({
  onGround,
  width = ISLAND_WIDTH
}: {
  onGround?: (g: Ground) => void
  width?: number
}): React.JSX.Element {
  const gltf = useGLTF(MODELS.island, false)
  const ref = useRef<Group>(null)
  const scene = useMemo(() => (onGround ? gltf.scene : gltf.scene.clone(true)), [gltf, onGround])
  const scale = useMemo(() => fit(scene, width, 'width'), [scene, width])
  useLayoutEffect(() => {
    const g = ref.current
    if (!g) return
    // Centre it on the origin and measure the walkable top.
    g.position.set(0, 0, 0)
    g.updateWorldMatrix(true, true)
    const box = new Box3().setFromObject(g)
    const c = box.getCenter(new Vector3())
    g.position.set(-c.x, -box.max.y * 0.85, -c.z)
    g.updateWorldMatrix(true, true)
    if (!onGround) return
    // Measuring the walkable top takes thousands of rays, so it is done once per model.
    let ground = grounds.get(scene)
    if (!ground) grounds.set(scene, (ground = new Ground(g)))
    onGround(ground)
  }, [onGround, scale, scene])
  return (
    <group ref={ref} scale={scale}>
      <primitive object={scene} />
    </group>
  )
}

/** A model standing on the ground at (x, z), clickable, with an optional small label. */
export function Prop({
  url,
  size,
  at,
  y,
  label,
  onClick,
  turn
}: {
  url: string
  size: number
  at: [number, number]
  y: number
  label?: string
  onClick?: () => void
  turn?: number
}): React.JSX.Element {
  const gltf = useGLTF(url, false)
  const scene = useMemo(() => gltf.scene.clone(true), [gltf])
  const { scale, lift, top } = useMemo(() => {
    // Model origins are at the centre, so raise each one until its base sits on the ground.
    const scale = fit(scene, size)
    const box = new Box3().setFromObject(scene)
    return { scale, lift: -box.min.y * scale, top: box.max.y }
  }, [scene, size])
  return (
    <group
      position={[at[0], y + lift, at[1]]}
      scale={scale}
      rotation={[0, turn ?? hash01(url) * 6, 0]}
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
        <Html position={[0, top + 0.4 / scale, 0]} center zIndexRange={[0, 0]}>
          <span className="pointer-events-none rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap text-white/90">
            {label}
          </span>
        </Html>
      )}
    </group>
  )
}

/** Shown over the canvas (not inside it) while the models stream in. */
export function LoadingBar(): React.JSX.Element | null {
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

/** Stars, glow and the slow-computer fallback: shared by every scene. */
export function Effects({
  quality,
  onQuality
}: {
  quality: Quality
  onQuality: (q: Quality) => void
}): React.JSX.Element {
  return (
    <>
      <Stars radius={120} depth={40} count={quality === 'high' ? 2600 : 800} factor={4} fade />
      {quality === 'high' && (
        <EffectComposer>
          <Bloom intensity={0.85} luminanceThreshold={0.8} luminanceSmoothing={0.25} mipmapBlur />
        </EffectComposer>
      )}
      <PerformanceMonitor onDecline={() => onQuality('low')} />
    </>
  )
}

export function Flight({ goal }: { goal: React.RefObject<Goal | null> }): null {
  const { camera, controls } = useThree()
  useFrame((_, dt) => {
    const c = controls as unknown as OrbitControlsImpl | null
    const g = goal.current
    if (!c || !g) return
    const k = 1 - Math.exp(-3.2 * dt)
    camera.position.lerp(g.pos, k)
    c.target.lerp(g.target, k)
    if (camera.position.distanceTo(g.pos) < 0.04 && c.target.distanceTo(g.target) < 0.04)
      goal.current = null
  })
  return null
}

/**
 * The island camera's extras: rides along with the avatar while Follow is on (keeping whatever pan
 * you have set), and stops panning from wandering off into empty sky.
 */
export function CameraRig({
  follow,
  followRef
}: {
  follow: boolean
  followRef: React.RefObject<Vector3 | null>
}): null {
  const { camera, controls } = useThree()
  const last = useRef<Vector3 | null>(null)
  useFrame((_, dt) => {
    const c = controls as unknown as OrbitControlsImpl | null
    if (!c) return
    const at = follow ? followRef.current : null
    if (at) {
      // Ease a ride point after the avatar and move camera and target by the same step.
      const ride = (last.current ??= c.target.clone())
      const step = ride.clone()
      ride.lerp(at, 1 - Math.exp(-3 * Math.min(dt, 0.1)))
      step.subVectors(ride, step)
      camera.position.add(step)
      c.target.add(step)
    } else last.current = null
    const t = c.target
    const back = new Vector3(
      MathUtils.clamp(t.x, -PAN_X, PAN_X),
      MathUtils.clamp(t.y, PAN_LOW, PAN_HIGH),
      MathUtils.clamp(t.z, -PAN_X, PAN_X)
    ).sub(t)
    t.add(back)
    camera.position.add(back)
  })
  return null
}
const PAN_X = 13
const PAN_LOW = -2
const PAN_HIGH = 22

/** Puts the camera where a scene wants it when the scene appears, and sets how far you may orbit. */
export function CameraStart({
  pos,
  target,
  min = 3,
  max = 40,
  maxPolar = Math.PI / 2.05,
  minPolar = 0.1
}: {
  pos: [number, number, number]
  target: [number, number, number]
  min?: number
  max?: number
  maxPolar?: number
  minPolar?: number
}): null {
  const { camera, controls } = useThree()
  useLayoutEffect(() => {
    camera.position.set(...pos)
    const c = controls as unknown as OrbitControlsImpl | null
    if (c) {
      c.target.set(...target)
      c.minDistance = min
      c.maxDistance = max
      c.maxPolarAngle = maxPolar
      c.minPolarAngle = minPolar
      c.update()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls])
  return null
}
