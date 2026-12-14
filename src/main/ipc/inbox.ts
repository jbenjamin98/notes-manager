import { shell } from 'electron'
import { type Output } from '../../shared/contract'
import { openThread } from '../services/google'
import { type Vault } from '../vault/vault'
import {
  acceptInsight,
  AUTO_KINDS,
  listFiled,
  markFiledReviewed,
  sourceTarget,
  unfile
} from '../insights/accept'
import { adjustSender } from '../gmail/importance'
import {
  getInsight,
  insightsFor,
  listInsights,
  setStatus as setInsightStatus,
  type InsightRow
} from '../insights/store'
import { ownerIsMe } from '../waiting/waiting'
import { getSettings } from '../services/settings'
import type { Ctx, Handlers } from './types'

const toItem = (i: InsightRow, me: string[]): Output<'inbox:list'>[number] => ({
  mine: ownerIsMe(i.owner, me),
  id: i.id,
  kind: i.kind,
  text: i.text,
  owner: i.owner,
  due: i.due,
  confidence: i.confidence,
  status: i.status,
  sourceType: i.sourceType,
  sourceLabel: i.sourceLabel,
  sourceSnippet: i.sourceSnippet,
  sourceAt: i.sourceAt,
  entities: i.entities
})

export function inboxHandlers(
  ctx: Ctx
): Pick<
  Handlers,
  | 'insights:analyze'
  | 'inbox:list'
  | 'inbox:accept'
  | 'inbox:dismiss'
  | 'inbox:open-source'
  | 'inbox:refresh'
  | 'inbox:filed'
  | 'inbox:filed-reviewed'
  | 'inbox:filed-undo'
  | 'insights:for-entity'
> {
  const vault = (): Vault => {
    const v = ctx.getVault()
    if (!v) throw new Error('Vault not ready')
    return v
  }

  return {
    'insights:analyze': ({ days }) => vault().insights(days),
    // Knowledge from email is filed on its own (see "inbox:filed"); only the rest is reviewed.
    'inbox:list': () =>
      listInsights(ctx.db, 'new')
        .filter((i) => !(AUTO_KINDS.includes(i.kind) && i.sourceType === 'email'))
        .map((i) => toItem(i, getSettings().meAliases)),
    'inbox:filed': () => listFiled(ctx.db, vault()),
    'inbox:filed-reviewed': async ({ id }) => {
      await markFiledReviewed(ctx.db, vault(), id)
      return null
    },
    'inbox:filed-undo': async ({ id }) => {
      await unfile(ctx.db, vault(), id)
      return null
    },
    'inbox:accept': ({ id, ...edits }) =>
      acceptInsight(ctx.db, vault(), id, new Date(), edits, getSettings().meAliases),
    'inbox:dismiss': ({ id, undo }) => {
      // Dismissing something that came from an email is a small vote against that sender.
      const row = getInsight(ctx.db, id)
      const thread =
        row?.sourceType === 'email' ? (row.sourceRef as { threadId?: string }).threadId : null
      if (thread) {
        const t = ctx.db
          .prepare('SELECT sender_email AS e FROM email_threads WHERE id = ?')
          .get(thread) as { e: string | null } | undefined
        if (t?.e) adjustSender(ctx.db, t.e, undo ? 1 : -1)
      }
      setInsightStatus(ctx.db, id, undo ? 'new' : 'dismissed')
      return null
    },
    'inbox:open-source': async ({ id }) => {
      const t = await sourceTarget(ctx.db, ctx.getVault(), id)
      if (t.url) void shell.openExternal(t.url)
      if (t.thread) {
        const row = ctx.db
          .prepare(
            'SELECT link_id AS linkId, subject FROM email_threads WHERE id = ? OR link_id = ? LIMIT 1'
          )
          .get(t.thread.id, t.thread.id) as { linkId: string | null; subject: string } | undefined
        openThread(row?.linkId ?? t.thread.id, row?.subject ?? t.thread.subject)
      }
      return { path: t.path }
    },
    'inbox:refresh': async () => ({ added: await ctx.runInsights() }),
    'insights:for-entity': ({ name }) =>
      insightsFor(ctx.db, name).map((i) => toItem(i, getSettings().meAliases))
  }
}
