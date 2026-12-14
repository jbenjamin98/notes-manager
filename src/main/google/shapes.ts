import { wallClock } from '../../shared/tz'

/** The time string the row parser already understands ("Fri, Nov 13, 2026, 10:47 AM"), in the user's zone. */
export function gmailTimeTitle(ms: number, tz?: string): string {
  const d = wallClock(new Date(ms), tz)
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

/** A Meet notes or transcript document, as the script hands it over. */
export interface MeetArtifact {
  /** The calendar event it was attached to, when the source knows (exact match). */
  eventId?: string | null
  fileId: string
  name: string
  kind: 'notes' | 'transcript'
  createdAt: string
  text: string
}
