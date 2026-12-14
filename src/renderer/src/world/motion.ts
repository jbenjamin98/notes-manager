/** What the avatar is doing, written by whatever drives it and read here every frame. */
export interface Motion {
  /** 0 standing, 1 moving (walk or run). */
  walk: number
  /** 0 walking pace, 1 running (blends the two clips). */
  run: number
  talking: boolean
  /** Pointing at something (right arm raised toward the front). */
  point: number
  /** A big wave hello (right arm up and swinging). */
  wave: number
  /** How big the talking gestures are: 0 = small, 1 = wide and expressive. */
  expressive: number
  /** Seconds, advances while the avatar lives. */
  t: number
}

export const newMotion = (): Motion => ({
  walk: 0,
  run: 0,
  talking: false,
  point: 0,
  wave: 0,
  expressive: 0,
  t: 0
})

export const HEIGHT = 2
