import { useEffect, useMemo, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  AnimationMixer,
  AnimationClip,
  Box3,
  Euler,
  LoopRepeat,
  Quaternion,
  Vector3,
  type Bone,
  type Object3D,
  type SkinnedMesh
} from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { MODELS } from './assets'
import { HEIGHT, type Motion } from './motion'

const q = new Quaternion()
const e = new Euler()
/** Turn a bone a little further from wherever the animation just left it. */
const add = (b: Bone | undefined, x = 0, y = 0, z = 0): void => {
  if (!b) return
  q.setFromEuler(e.set(x, y, z))
  b.quaternion.multiply(q)
}

/** Bones that get extra movement on top of the animation clips. */
const LAYERED = [
  'Spine',
  'Spine01',
  'Head',
  'neck',
  'LeftArm',
  'RightArm',
  'LeftForeArm',
  'RightForeArm',
  'LeftHand',
  'RightHand'
]

const from = new Vector3()
const to = new Vector3()
const turn = new Quaternion()
const frame = new Quaternion()
const world = new Quaternion()
/**
 * Point a bone (towards its child) along a direction given in the avatar's own space, blended by
 * `weight`. It takes the shortest turn from the current pose, so the limb does not corkscrew.
 */
function aim(
  root: Object3D,
  bone: Bone | undefined,
  dir: [number, number, number],
  weight: number
): void {
  const child = bone?.children.find((c) => (c as Bone).isBone)
  if (!bone?.parent || !child || weight <= 0) return
  bone.updateWorldMatrix(true, true)
  bone.getWorldPosition(from)
  child.getWorldPosition(to).sub(from).normalize()
  from
    .set(...dir)
    .normalize()
    .applyQuaternion(root.getWorldQuaternion(frame))
  turn.setFromUnitVectors(to, from)
  bone.getWorldQuaternion(world).premultiply(turn)
  bone.parent.getWorldQuaternion(frame).invert()
  bone.quaternion.slerp(world.premultiply(frame), Math.min(1, weight))
}

/**
 * The user's rigged avatar. The skeleton plays real Walk and Run clips (moves.glb, same bones),
 * and a standing pose taken from the first frame of the walk clip; talking, pointing and waving are layered on top by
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

    // Standing: the first frame of the walk clip, held (arms hang the way the animator made them).
    const walk = moves.animations.find((c) => c.name === 'walk')!
    // One frame of it: every track keeps just its first key.
    const idle = new AnimationClip(
      'idle',
      1,
      walk.tracks.map((tr) => {
        const n = tr.getValueSize()
        return new (
          tr.constructor as new (
            name: string,
            times: ArrayLike<number>,
            values: ArrayLike<number>
          ) => typeof tr
        )(tr.name, [0], Array.from(tr.values.slice(0, n)))
      })
    )
    const mixer = new AnimationMixer(root)
    const acts = {
      idle: mixer.clipAction(idle),
      walk: mixer.clipAction(walk),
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

  const posed = useMemo(
    () =>
      LAYERED.flatMap((n) => (bones[n] ? [[bones[n], bones[n].quaternion.clone()] as const] : [])),
    [bones]
  )

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const m = motion.current
    m.t += dt
    const t = m.t
    const w = m.walk
    acts.idle.setEffectiveWeight(Math.max(0.001, 1 - w))
    acts.walk.setEffectiveWeight(w * (1 - m.run) + 0.0001)
    acts.run.setEffectiveWeight(w * m.run + 0.0001)
    // The mixer only rewrites a bone whose animated value changed, so take last frame's extra
    // movement off first; otherwise it piles up and twists the limb.
    for (const [bone, pose] of posed) bone.quaternion.copy(pose)
    mixer.update(dt)
    for (const [bone, pose] of posed) pose.copy(bone.quaternion)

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
      const k = 0.3 + m.expressive * 0.5
      const beat = Math.sin(t * 2.3) * 0.5 + 0.5
      const g1 = Math.sin(t * 3.1) * k
      const g2 = Math.sin(t * 2.6 + 1.3) * k
      add(B.LeftArm, 0.15 * beat * k, 0, 0.35 * k * (0.5 + 0.5 * Math.sin(t * 1.7)))
      add(B.RightArm, 0.15 * beat * k, 0, -0.35 * k * (0.5 + 0.5 * Math.sin(t * 1.9 + 1)))
      add(B.LeftForeArm, 0.7 * k + g1 * 0.3, 0, 0)
      add(B.RightForeArm, 0.7 * k + g2 * 0.3, 0, 0)
      add(B.LeftHand, 0, g1 * 0.4, 0)
      add(B.RightHand, 0, g2 * 0.4, 0)
    }
    // The right hand is on the avatar's -x side; it faces +z.
    if (m.point > 0.01) {
      aim(root, B.RightArm, [-0.35, -0.1, 1], m.point)
      aim(root, B.RightForeArm, [-0.15, 0.05, 1], m.point)
    }
    if (m.wave > 0.01) {
      // Upper arm out to the side, forearm up, and the forearm alone swings.
      aim(root, B.RightArm, [-1, -0.1, 0.25], m.wave)
      aim(root, B.RightForeArm, [-0.25 + Math.sin(t * 7) * 0.4, 1, 0.3], m.wave)
    }
    // A little bounce in each step.
    root.position.y = lift * scale + Math.abs(Math.sin(t * 7.5)) * 0.03 * w
  })

  return <primitive object={root} scale={scale} position={[0, lift * scale, 0]} />
}

useGLTF.preload(MODELS.avatar, false)
useGLTF.preload(MODELS.moves, false)
