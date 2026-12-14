import type { CalendarScrape } from '../calendar/sync'
import type { MailBody } from './mailBody'
import type { CrawlOptions, GmailScrape } from '../gmail/sync'
import type { BridgeClient } from './bridge'
import { BridgeError } from './bridge'
import type { Db } from '../db'
import type { Vault } from '../vault/vault'
import { applyMeetArtifacts, knownArtifacts, type MeetingRead } from './meet'

/**
 * Reads Google through the user's Apps Script web app. When it is not set up or signed out, the
 * answer is "signed out" so the last-good data stays and the UI shows how to reconnect.
 */
export interface ExtrasDeps {
  db: Db
  settings: () => { meetNotes: boolean; meetFullText?: boolean }
  onMeeting?: (m: MeetingRead) => Promise<unknown>
}

const signedOutCal: CalendarScrape = {
  signedIn: false,
  events: [],
  details: [],
  owner: null,
  selfEmail: null
}

export class GoogleHub {
  constructor(
    private bridge: BridgeClient,
    private extrasDeps?: ExtrasDeps
  ) {}

  private soft<T>(err: unknown, empty: T): T {
    // Not signed in / not set up are states, not failures; everything else surfaces as an error.
    if (err instanceof BridgeError && (err.code === 'needs-login' || err.code === 'not-configured'))
      return empty
    throw err
  }

  async calendar(): Promise<CalendarScrape> {
    try {
      return await this.bridge.calendar()
    } catch (err) {
      return this.soft(err, signedOutCal)
    }
  }

  /** Meet notes into the vault. Returns an error to show, or null. */
  async extras(vault: Vault | null): Promise<string | null> {
    const d = this.extrasDeps
    if (!d) return null
    const s = d.settings()
    return bridgeExtras(
      this.bridge,
      d.db,
      vault,
      { meetNotes: s.meetNotes, meetFullText: s.meetFullText },
      d.onMeeting
    )
  }

  /** Is any source set up to read mail? */
  mailAvailable(): boolean {
    return this.bridge.configured()
  }

  /** Email text for the insight reader; empty when signed out or not set up. */
  async mailBodies(ids: string[]): Promise<MailBody[]> {
    try {
      return await this.bridge.mailBodies(ids)
    } catch (err) {
      return this.soft(err, [])
    }
  }

  async mail(o: CrawlOptions): Promise<GmailScrape> {
    try {
      return await this.bridge.mail(o)
    } catch (err) {
      return this.soft(err, {
        signedIn: false,
        selfEmail: null,
        rows: [],
        starred: [],
        pages: 0,
        reachedCutoff: false
      })
    }
  }
}

/** Meet notes through the bridge. Never throws. */
export async function bridgeExtras(
  bridge: BridgeClient,
  db: Db,
  vault: Vault | null,
  s: { meetNotes: boolean; meetFullText?: boolean },
  onMeeting?: (m: MeetingRead) => Promise<unknown>
): Promise<string | null> {
  if (!bridge.configured()) return null
  let error: string | null = null
  if (s.meetNotes && vault) {
    try {
      const arts = await bridge.meet([...knownArtifacts(db)])
      await applyMeetArtifacts(db, vault, arts, { fullText: s.meetFullText, onMeeting })
    } catch (err) {
      error = `Meet notes: ${(err as Error).message}`
    }
  }
  return error
}
