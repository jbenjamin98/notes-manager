import { getSettings } from '../services/settings'
import { learnAndSave, loadStyle, saveStyle } from '../voice/voice'
import type { Ctx, Handlers } from './types'

export function voiceHandlers(
  ctx: Ctx
): Pick<Handlers, 'voice:get' | 'voice:learn' | 'voice:save'> {
  const vault = (): NonNullable<ReturnType<Ctx['getVault']>> => {
    const v = ctx.getVault()
    if (!v) throw new Error('Vault not ready')
    return v
  }
  return {
    'voice:get': () => loadStyle(vault()),
    'voice:learn': async () => {
      const s = getSettings()
      try {
        const r = await learnAndSave({
          db: ctx.db,
          vault: vault(),
          llm: ctx.llm,
          exclude: s.assistant.styleExclude,
          mailBodies:
            s.google.readMailBodies && ctx.hub.mailAvailable()
              ? (ids) => ctx.hub.mailBodies(ids)
              : undefined
        })
        return { ok: true, message: 'Learned from your writing.', ...r }
      } catch (e) {
        return {
          ok: false,
          message: e instanceof Error ? e.message : 'Could not learn your style.',
          guide: '',
          counts: { email: 0, chat: 0, notes: 0 }
        }
      }
    },
    'voice:save': async ({ guide }) => {
      await saveStyle(ctx.db, vault(), guide)
      return null
    }
  }
}
