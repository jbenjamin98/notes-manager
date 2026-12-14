/** Where a character may walk: the island's top, or the flat floor of a room. */
export interface Walk {
  walkable: (x: number, z: number) => boolean
  y: (x: number, z: number) => number
  near: (fx: number, fz: number, spread: number, rnd: () => number) => [number, number]
}

/** A flat rectangular floor centred on the origin. */
export class FlatFloor implements Walk {
  constructor(
    private hx: number,
    private hz: number,
    private height = 0,
    /** Boxes (x, z, half-width, half-depth) the character must stay out of. */
    private blocked: [number, number, number, number][] = []
  ) {}
  walkable(x: number, z: number): boolean {
    if (Math.abs(x) > this.hx || Math.abs(z) > this.hz) return false
    return !this.blocked.some(([bx, bz, w, d]) => Math.abs(x - bx) < w && Math.abs(z - bz) < d)
  }
  y(): number {
    return this.height
  }
  near(fx: number, fz: number, spread: number, rnd: () => number): [number, number] {
    for (let t = 0; t < 40; t++) {
      const x = (fx + (rnd() - 0.5) * 2 * spread) * this.hx
      const z = (fz + (rnd() - 0.5) * 2 * spread) * this.hz
      if (this.walkable(x, z)) return [x, z]
    }
    return [0, 0]
  }
}
