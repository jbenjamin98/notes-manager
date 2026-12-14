import portrait from '../assets/avatar-portrait.png'
import { PERSONAS } from '@shared/personas'
import type { Mood } from '@shared/avatarMood'

/**
 * The Co-Pilot's face is the owner's own avatar: a head-and-shoulders portrait rendered from the
 * 3D model (scripts/render-avatar-portrait.mjs). The full 3D avatar lives in the Action Center's 3D
 * view; small places use this picture. `live` adds a slow breathing motion and a ring that shows
 * the mood; both respect reduced-motion.
 */
const RING: Partial<Record<Mood, string>> = {
  thinking: 'var(--accent)',
  talking: 'var(--accent)',
  happy: '#34d399',
  concerned: '#f59e0b',
  surprised: '#38bdf8'
}

export default function PersonaAvatar({
  size = 36,
  thinking = false,
  mood = 'idle',
  live = false,
  className = ''
}: {
  size?: number
  /** A gentle pulse while waiting. */
  thinking?: boolean
  mood?: Mood
  live?: boolean
  className?: string
}): React.JSX.Element {
  const [a, b] = PERSONAS.me.colors
  const ring = live ? RING[mood] : undefined
  return (
    <span
      role="img"
      aria-label="Your Co-Pilot"
      className={`relative inline-block shrink-0 overflow-hidden rounded-full ${thinking || (live && (mood === 'thinking' || mood === 'talking')) ? 'avatar-think' : ''} ${className}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(145deg, ${a}33, ${b}55)`,
        boxShadow: ring ? `0 0 0 2px ${ring}` : `0 0 0 1px ${a}44`
      }}
    >
      <img
        src={portrait}
        alt=""
        draggable={false}
        className={`h-full w-full object-cover ${live && mood !== 'sleepy' ? 'avp-breathe' : ''}`}
        style={{ objectPosition: '50% 38%', transform: 'scale(1.18) translateY(6%)' }}
      />
    </span>
  )
}
