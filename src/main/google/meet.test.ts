import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../db'
import { Vault } from '../vault/vault'
import { applyEvents } from '../calendar/sync'
import { gmailTimeTitle } from './shapes'
import { applyMeetArtifacts, matchEvent, titleOf } from './meet'

describe('Meet notes into the vault', () => {
  it('matches "Title - Notes by Gemini" to the meeting and appends once', async () => {
    const root = mkdtempSync(join(tmpdir(), 'nm-meet-'))
    mkdirSync(join(root, 'notes', '2026'), { recursive: true })
    const db = openDb(':memory:')
    const vault = new Vault(db, root, () => ['Me'])
    await vault.init()
    try {
      applyEvents(db, [
        {
          id: 'E1',
          date: '2026-11-13',
          startTime: '15:00',
          endTime: '15:30',
          allDay: false,
          title: 'NextMRO Weekly 11/13',
          status: 'accepted',
          kind: 'meeting'
        },
        {
          id: 'E2',
          date: '2026-11-13',
          startTime: '16:00',
          endTime: '16:30',
          allDay: false,
          title: 'Budget review',
          status: null,
          kind: 'meeting'
        }
      ])
      expect(titleOf('NextMRO Weekly 11/13 - Notes by Gemini')).toBe('NextMRO Weekly 11/13')
      const art = {
        fileId: 'F1',
        name: 'NextMRO Weekly - Notes by Gemini',
        kind: 'notes' as const,
        createdAt: '2026-11-13T20:40:00Z',
        text: 'Summary\nCutover moves to Dec 4.'
      }
      expect(matchEvent(db, art)?.id).toBe('E1')
      const r1 = await applyMeetArtifacts(db, vault, [art])
      expect(r1).toEqual({ written: 1, unmatched: 0 })
      const path = (
        db.prepare("SELECT note_path AS p FROM meet_artifacts WHERE file_id = 'F1'").get() as {
          p: string
        }
      ).p
      const md = readFileSync(join(root, path), 'utf8')
      expect(md).toContain('## Notes by Gemini (Meet)')
      expect(md).toContain('Cutover moves to Dec 4.')
      expect(md).toContain('calendar_event_id: "E1"')
      const r2 = await applyMeetArtifacts(db, vault, [art]) // again: nothing doubled
      expect(r2.written).toBe(0)
      expect(
        (readFileSync(join(root, path), 'utf8').match(/Notes by Gemini \(Meet\)/g) ?? []).length
      ).toBe(1)
      const r3 = await applyMeetArtifacts(db, vault, [
        { ...art, fileId: 'F2', name: 'Unknown meeting - Transcript', kind: 'transcript' }
      ])
      expect(r3).toEqual({ written: 0, unmatched: 1 })
    } finally {
      await vault.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('mail times', () => {
  it("are written in the form the row parser reads, in the owner's zone", () => {
    expect(gmailTimeTitle(Date.UTC(2026, 10, 13, 15, 47), 'America/New_York')).toBe(
      'Fri, Nov 13, 2026, 10:47 AM'
    )
  })
})
