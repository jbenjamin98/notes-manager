import { Box3, Vector3, type BufferGeometry, type Group, type Mesh } from 'three'
import { hash01 } from './look'

export const ISLAND_WIDTH = 22

/** A seeded random stream, so the layout is the same every visit. */
export const seeded = (s: string): (() => number) => {
  let n = 0
  return () => hash01(s, n++)
}

/** The scale that makes a model's height (or widest side) `size`. */
export function fit(scene: Group, size: number, by: 'height' | 'width' = 'height'): number {
  const b = new Box3().setFromObject(scene)
  const d = b.getSize(new Vector3())
  return size / (by === 'height' ? d.y : Math.max(d.x, d.z))
}

/** Camera goal: the camera and its target ease there, and stop the moment you take hold. */
export interface Goal {
  pos: Vector3
  target: Vector3
}
export const goalOf = (pos: [number, number, number], target: [number, number, number]): Goal => ({
  pos: new Vector3(...pos),
  target: new Vector3(...target)
})

/** The first mesh of a model as a plain geometry, with its node transform baked in (quantized models need it). */
export function firstGeometry(scene: Group): BufferGeometry | null {
  scene.updateWorldMatrix(true, true)
  let out: BufferGeometry | null = null
  scene.traverse((o) => {
    const m = o as Mesh
    if (!out && m.isMesh) out = m.geometry.clone().applyMatrix4(m.matrixWorld)
  })
  return out
}
