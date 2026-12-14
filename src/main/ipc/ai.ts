import { assistantHints } from '../assistant/hints'
import { type Output } from '../../shared/contract'
import { getSettings, updateSettings } from '../services/settings'
import { z } from 'zod'
import { PROVIDERS } from '../llm/providers'
import type { Ctx, Handlers } from './types'

/** Provider status for the AI settings and diagnostics. */
export function llmStatusFor(ctx: Ctx): Output<'llm:status'> {
  const st = ctx.llm.status()
  const custom = getSettings().llm.models
  return {
    enabled: getSettings().llm.enabled,
    budget: ctx.llm.budget(),
    usage: ctx.llm.usageByFeature(),
    cacheHits: ctx.llm.cacheHitsToday(),
    history: ctx.llm.history(7),
    events: ctx.llm.recentEvents(8),
    canStoreKeys: ctx.secrets.canStore(),
    providers: st.providers.map((p) => {
      const m = PROVIDERS[p.id]
      const over = custom[p.id] ?? {}
      return {
        ...p,
        label: m.label,
        blurb: m.blurb,
        manageUrl: m.manageUrl,
        models: { extract: over.extract || m.models.extract, chat: over.chat || m.models.chat },
        modelsCustom: !!(over.extract || over.chat)
      }
    })
  }
}

export function aiHandlers(
  ctx: Ctx
): Pick<
  Handlers,
  | 'assistant:send'
  | 'assistant:history'
  | 'assistant:hints'
  | 'assistant:unread'
  | 'assistant:mark-read'
  | 'assistant:action'
  | 'assistant:apply'
  | 'assistant:dismiss'
  | 'assistant:clear'
  | 'llm:status'
  | 'llm:connect'
  | 'llm:cancel-connect'
  | 'llm:disconnect'
  | 'llm:models'
  | 'llm:configure'
  | 'llm:test'
> {
  const llmStatus = (): Output<'llm:status'> => llmStatusFor(ctx)

  return {
    'assistant:send': ({ text, mode, quiet }) => ctx.assistant.send(text, mode ?? 'auto', quiet),
    'assistant:history': () => ctx.assistant.history(),
    'assistant:hints': () => assistantHints(ctx.db),
    'assistant:unread': () => ctx.assistant.unread(),
    'assistant:mark-read': () => {
      ctx.assistant.markRead()
      ctx.getWindow()?.webContents.send('assistant:changed', { unread: 0 })
      return null
    },
    'assistant:action': (a) => ctx.assistant.runAction(a),
    'assistant:apply': ({ messageId, index, edits }) =>
      ctx.assistant.apply(messageId, index, edits),
    'assistant:dismiss': ({ messageId, index }) => ctx.assistant.dismiss(messageId, index),
    'assistant:clear': () => {
      ctx.assistant.clear()
      return null
    },
    'llm:status': () => llmStatus(),
    'llm:connect': async () => {
      if (!ctx.secrets.canStore())
        throw new Error('This computer cannot encrypt secrets, so the sign-in cannot be saved.')
      await ctx.openrouter.connect()
      ctx.llm.resetHealth('openrouter')
      return llmStatus()
    },
    'llm:cancel-connect': () => {
      ctx.openrouter.cancel()
      return null
    },
    'llm:disconnect': () => {
      ctx.secrets.delete('llm.openrouter')
      ctx.llm.resetHealth('openrouter')
      return llmStatus()
    },
    'llm:models': async () => {
      try {
        const res = await fetch(`${PROVIDERS.openrouter.base}/models`)
        const j = (await res.json()) as { data?: { id?: string; name?: string }[] }
        return (j.data ?? [])
          .filter((m): m is { id: string; name?: string } => typeof m.id === 'string')
          .map((m) => ({ id: m.id, name: m.name ?? m.id }))
          .sort((a, b) => a.id.localeCompare(b.id))
      } catch {
        return []
      }
    },
    'llm:configure': ({ models }) => {
      const cur = getSettings().llm
      const entry: Record<string, string> = {}
      for (const t of ['extract', 'chat'] as const) {
        const v = models[t].trim()
        if (v) entry[t] = v
      }
      const next = { ...cur.models }
      if (Object.keys(entry).length) next.openrouter = entry
      else delete next.openrouter
      updateSettings({ llm: { ...cur, models: next } })
      return llmStatus()
    },
    'llm:test': async () => {
      try {
        ctx.llm.resetHealth('openrouter')
        const r = await ctx.llm.generateJson({
          tier: 'extract',
          system: 'Reply with ONLY this JSON: {"ok": true}',
          user: 'ping',
          schema: z.object({ ok: z.boolean() }),
          only: 'openrouter'
        })
        return { ok: true, message: `Working (${r.provider}, ${r.model}).` }
      } catch (err) {
        return { ok: false, message: (err as Error).message }
      }
    }
  }
}
