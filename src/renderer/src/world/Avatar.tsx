import { useEffect, useMemo, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { Box3, Euler, Quaternion, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { MODELS } from './assets'

/** What the avatar is doing, written by the agent's brain and read here every frame. */
export interface Motion {
  /** 0 standing, 1 walking at full pace. */
  walk: number
  talking: boolean
  /** Pointing at something (arm raised). */
  point: number
  /** Seconds, advances while the avatar lives. */
  t: number
}

export const HEIGHT = 2
/** The model is in a T-pose: how far the arms come down to the sides. */
const ARM_DOWN = 1.2

const q = new Quaternion()
const e = new Euler()
const ofs = (b: Bone | undefined, rest: Quaternion, x = 0, y = 0, z = 0): void => {
  if (!b) return
  q.setFromEuler(e.set(x, y, z))
  b.quaternion.copy(rest).multiply(q)
}

/**
 * The user's rigged avatar. The model has a skeleton but only a rest pose (one frame of
 * animation), so it walks, idles and talks with a small procedural rig: swinging limbs, a
 * breathing spine, a nodding head. It is cloned so it can stand in several places.
 */
export default function Avatar({
  motion
}: {
  motion: MutableRefObject<Motion>
}): React.JSX.Element {
  const gltf = useGLTF(MODELS.avatar, false)
  const { root, bones, rest, scale, lift } = useMemo(() => {
    const root = clone(gltf.scene)
    const bones: Record<string, Bone> = {}
    root.traverse((o: Object3D) => {
      if ((o as Bone).isBone) bones[o.name] = o as Bone
    })
    const rest: Record<string, Quaternion> = {}
    for (const [n, b] of Object.entries(bones)) rest[n] = b.quaternion.clone()
    root.updateWorldMatrix(true, true)
    // Measure the skinned body.
    const box = new Box3()
    root.traverse((o) => {
      const sk = o as SkinnedMesh
      if (!sk.isSkinnedMesh) return
      sk.skeleton.update()
      sk.computeBoundingBox()
      // In the skin's own units: the armature's 0.01 scale cancels out in the bind pose.
      box.union(sk.boundingBox)
    })
    const size = box.getSize(new Vector3())
    return { root, bones, rest, scale: HEIGHT / (size.y || 1), lift: -box.min.y }
  }, [gltf])

  useEffect(() => {
    root.traverse((o) => {
      o.frustumCulled = false // a skinned mesh moves outside its bind-pose box
    })
  }, [root])

  useFrame((_, dt) => {
    const m = motion.current
    m.t += dt
    const t = m.t
    const w = m.walk
    const ph = t * 7.5
    const s = Math.sin(ph)
    const c = Math.cos(ph)
    const breathe = Math.sin(t * 1.8) * 0.02
    const talk = m.talking ? Math.sin(t * 9) * 0.5 + Math.sin(t * 5.3) * 0.5 : 0
    const B = bones
    const R = rest
    ofs(B.LeftUpLeg, R.LeftUpLeg, s * 0.7 * w)
    ofs(B.RightUpLeg, R.RightUpLeg, -s * 0.7 * w)
    ofs(B.LeftLeg, R.LeftLeg, Math.max(0, -c) * 0.8 * w)
    ofs(B.RightLeg, R.RightLeg, Math.max(0, c) * 0.8 * w)
    ofs(B.LeftArm, R.LeftArm, -s * 0.5 * w, 0, -ARM_DOWN)
    ofs(B.RightArm, R.RightArm, s * 0.5 * w - m.point * 1.2, 0, ARM_DOWN)
    ofs(B.LeftForeArm, R.LeftForeArm, 0.15 + talk * 0.15)
    ofs(B.RightForeArm, R.RightForeArm, 0.15 + m.point * 0.3)
    ofs(B.Spine, R.Spine, breathe, s * 0.08 * w)
    ofs(B.Spine01, R.Spine01, breathe * 0.7, -s * 0.06 * w)
    ofs(B.Hips, R.Hips, 0, -s * 0.05 * w, 0)
    const look = Math.sin(t * 0.5) * 0.35 * (1 - w) * (m.talking ? 0.2 : 1)
    ofs(B.Head, R.Head, talk * 0.12 + 0.03, look, 0)
    ofs(B.neck, R.neck, talk * 0.05)
    // A little bounce in each step.
    root.position.y = lift * scale + Math.abs(c) * 0.04 * w
  })

  return <primitive object={root} scale={scale} position={[0, lift * scale, 0]} />
}

useGLTF.preload(MODELS.avatar, false)
