import { useEffect, useMemo, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  AnimationClip,
  AnimationMixer,
  Box3,
  Euler,
  LoopRepeat,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  type Bone,
  type Object3D,
  type SkinnedMesh
} from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { MODELS } from './assets'
import { HEIGHT, type Motion } from './motion'

/** The model is in a T-pose: how far the arms come down to the sides when standing. */
const ARM_DOWN = 1.25

const q = new Quaternion()
const e = new Euler()
/** Turn a bone a little further from wherever the animation just left it. */
const add = (b: Bone | undefined, x = 0, y = 0, z = 0): void => {
  if (!b) return
  q.setFromEuler(e.set(x, y, z))
  b.quaternion.multiply(q)
}

/**
 * The user's rigged avatar. The skeleton plays real Walk and Run clips (moves.glb, same bones),
 * and a standing pose built from the rest pose; talking, pointing and waving are layered on top by
 * turning bones a little further each frame, so the arms and hands can do much more than walk.
 */
export default function Avatar({
  motion
}: {
  motion: MutableRefObject<Motion>
}): React.JSX.Element {
  const gltf = useGLTF(MODELS.avatar, false)
  const moves = useGLTF(MODELS.moves, false)
  const { root, bones, scale, lift, mixer, acts } = useMemo(() => {
    const root = clone(gltf.scene)
    const bones: Record<string, Bone> = {}
    root.traverse((o: Object3D) => {
      if ((o as Bone).isBone) bones[o.name] = o as Bone
    })
    root.updateWorldMatrix(true, true)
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

    // Standing: the rest pose with the arms brought down from the T-pose.
    const tracks: (QuaternionKeyframeTrack | VectorKeyframeTrack)[] = []
    for (const [n, b] of Object.entries(bones)) {
      const r = b.quaternion.clone()
      if (n === 'LeftArm') r.multiply(new Quaternion().setFromEuler(new Euler(0, 0, -ARM_DOWN)))
      if (n === 'RightArm') r.multiply(new Quaternion().setFromEuler(new Euler(0, 0, ARM_DOWN)))
      tracks.push(new QuaternionKeyframeTrack(`${n}.quaternion`, [0], r.toArray()))
    }
    if (bones.Hips)
      tracks.push(new VectorKeyframeTrack('Hips.position', [0], bones.Hips.position.toArray()))
    const idle = new AnimationClip('idle', 1, tracks)
    const mixer = new AnimationMixer(root)
    const acts = {
      idle: mixer.clipAction(idle),
      walk: mixer.clipAction(moves.animations.find((c) => c.name === 'walk')!),
      run: mixer.clipAction(moves.animations.find((c) => c.name === 'run')!)
    }
    for (const a of Object.values(acts)) a.setLoop(LoopRepeat, Infinity).play()
    return { root, bones, scale: HEIGHT / (size.y || 1), lift: -box.min.y, mixer, acts }
  }, [gltf, moves])

  useEffect(() => {
    root.traverse((o) => {
      o.frustumCulled = false // a skinned mesh moves outside its bind-pose box
    })
    return () => {
      mixer.stopAllAction()
    }
  }, [root, mixer])

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const m = motion.current
    m.t += dt
    const t = m.t
    const w = m.walk
    acts.idle.setEffectiveWeight(Math.max(0.001, 1 - w))
    acts.walk.setEffectiveWeight(w * (1 - m.run) + 0.0001)
    acts.run.setEffectiveWeight(w * m.run + 0.0001)
    mixer.update(dt)

    // Layered on top: breathing, talking, pointing, waving.
    const B = bones
    const still = 1 - w
    const breathe = Math.sin(t * 1.8) * 0.02 * still
    add(B.Spine, breathe)
    add(B.Spine01, breathe * 0.7)
    const talk = m.talking ? Math.sin(t * 9) * 0.5 + Math.sin(t * 5.3) * 0.5 : 0
    const look = Math.sin(t * 0.5) * 0.35 * still * (m.talking ? 0.2 : 1)
    add(B.Head, talk * 0.12 + 0.03 * still, look, 0)
    add(B.neck, talk * 0.05)
    if (m.talking && still > 0.5) {
      // Gestures: both hands move while it speaks, wider the more expressive it is.
      const k = 0.35 + m.expressive * 0.9
      const beat = Math.sin(t * 2.3) * 0.5 + 0.5
      const g1 = Math.sin(t * 3.1) * k
      const g2 = Math.sin(t * 2.6 + 1.3) * k
      add(B.LeftArm, 0.3 * beat * k, 0, 0.5 * k * (0.5 + 0.5 * Math.sin(t * 1.7)))
      add(B.RightArm, 0.3 * beat * k, 0, -0.5 * k * (0.5 + 0.5 * Math.sin(t * 1.9 + 1)))
      add(B.LeftForeArm, 0.9 * k + g1 * 0.5, 0, 0)
      add(B.RightForeArm, 0.9 * k + g2 * 0.5, 0, 0)
      add(B.LeftHand, 0, g1 * 0.4, 0)
      add(B.RightHand, 0, g2 * 0.4, 0)
    }
    if (m.point > 0.01) {
      add(B.RightArm, -m.point * 1.3, 0, -m.point * 0.9)
      add(B.RightForeArm, m.point * 0.3, 0, 0)
    }
    if (m.wave > 0.01) {
      add(B.RightArm, 0, 0, -m.wave * 2.4)
      add(B.RightForeArm, m.wave * (0.5 + Math.sin(t * 9) * 0.5), 0, 0)
      add(B.RightHand, 0, Math.sin(t * 9) * 0.5 * m.wave, 0)
    }
    // A little bounce in each step.
    root.position.y = lift * scale + Math.abs(Math.sin(t * 7.5)) * 0.03 * w
  })

  return <primitive object={root} scale={scale} position={[0, lift * scale, 0]} />
}

useGLTF.preload(MODELS.avatar, false)
useGLTF.preload(MODELS.moves, false)
