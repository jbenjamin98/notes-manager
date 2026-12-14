import { Box3, Mesh, Object3D, Raycaster, Vector3 } from 'three'

/**
 * A height map of the island's top, sampled once with rays, so walking and placing things is a
 * cheap lookup instead of a raycast per frame.
 */
export class Ground {
  readonly n = 56
  readonly box: Box3
  private h: Float32Array
  private ok: Uint8Array
  readonly topY: number

  constructor(island: Object3D) {
    island.updateWorldMatrix(true, true)
    this.box = new Box3().setFromObject(island)
    this.h = new Float32Array(this.n * this.n)
    this.ok = new Uint8Array(this.n * this.n)
    const meshes: Mesh[] = []
    island.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh)
    })
    const ray = new Raycaster()
    const down = new Vector3(0, -1, 0)
    const top = this.box.max.y + 1
    let topY = this.box.min.y
    for (let j = 0; j < this.n; j++)
      for (let i = 0; i < this.n; i++) {
        const [x, z] = this.world(i, j)
        ray.set(new Vector3(x, top, z), down)
        const hit = ray.intersectObjects(meshes, false)[0]
        if (hit?.face && hit.face.normal.y > 0.35) {
          this.h[j * this.n + i] = hit.point.y
          this.ok[j * this.n + i] = 1
          topY = Math.max(topY, hit.point.y)
        }
      }
    this.topY = topY
    // Keep only the top plateau: the rim and the cliffs are not for walking.
    const low = topY - (this.box.max.y - this.box.min.y) * 0.22
    for (let k = 0; k < this.ok.length; k++) if (this.h[k] < low) this.ok[k] = 0
    // And keep a margin from the edge.
    const keep = this.ok.slice()
    for (let j = 0; j < this.n; j++)
      for (let i = 0; i < this.n; i++) {
        if (!keep[j * this.n + i]) continue
        for (let dj = -2; dj <= 2; dj++)
          for (let di = -2; di <= 2; di++) {
            const ii = i + di
            const jj = j + dj
            if (ii < 0 || jj < 0 || ii >= this.n || jj >= this.n || !keep[jj * this.n + ii])
              this.ok[j * this.n + i] = 0
          }
      }
  }

  private world(i: number, j: number): [number, number] {
    const f = (a: number, b: number, k: number): number => a + ((b - a) * k) / (this.n - 1)
    return [f(this.box.min.x, this.box.max.x, i), f(this.box.min.z, this.box.max.z, j)]
  }

  private cell(x: number, z: number): [number, number] {
    const i = Math.round(((x - this.box.min.x) / (this.box.max.x - this.box.min.x)) * (this.n - 1))
    const j = Math.round(((z - this.box.min.z) / (this.box.max.z - this.box.min.z)) * (this.n - 1))
    return [Math.max(0, Math.min(this.n - 1, i)), Math.max(0, Math.min(this.n - 1, j))]
  }

  walkable(x: number, z: number): boolean {
    const [i, j] = this.cell(x, z)
    return this.ok[j * this.n + i] === 1
  }

  /** Ground height at a point (the top of the island when the point is off the walkable part). */
  y(x: number, z: number): number {
    const [i, j] = this.cell(x, z)
    return this.ok[j * this.n + i] ? this.h[j * this.n + i] : this.topY
  }

  /** A walkable point near (x, z) in island-fraction coordinates (-1..1 across the island). */
  near(fx: number, fz: number, spread: number, rnd: () => number): [number, number] {
    const cx = (this.box.min.x + this.box.max.x) / 2
    const cz = (this.box.min.z + this.box.max.z) / 2
    const hx = (this.box.max.x - this.box.min.x) / 2
    const hz = (this.box.max.z - this.box.min.z) / 2
    for (let t = 0; t < 60; t++) {
      const x = cx + (fx + (rnd() - 0.5) * 2 * spread) * hx
      const z = cz + (fz + (rnd() - 0.5) * 2 * spread) * hz
      if (this.walkable(x, z)) return [x, z]
    }
    // Fall back to the nearest walkable cell to the centre.
    for (let t = 0; t < this.ok.length; t++) {
      const k = (t * 7919) % this.ok.length
      if (this.ok[k]) return this.world(k % this.n, Math.floor(k / this.n))
    }
    return [cx, cz]
  }
}
