import { decide, proposeRelations, relationGraph } from '../entities/relations'
import type { Ctx, Handlers } from './types'

export function relationsHandlers(
  ctx: Ctx
): Pick<Handlers, 'relations:graph' | 'relations:analyze' | 'relations:decide'> {
  return {
    'relations:graph': () => relationGraph(ctx.db),
    'relations:analyze': async () => {
      try {
        const proposed = await proposeRelations(ctx.db, ctx.llm)
        return {
          ok: true,
          proposed,
          message: proposed
            ? `Found ${proposed} relationships to look at.`
            : 'Nothing new to look at.'
        }
      } catch (e) {
        return {
          ok: false,
          proposed: 0,
          message: e instanceof Error ? e.message : 'Could not look for relationships.'
        }
      }
    },
    'relations:decide': ({ a, b, ...d }) => {
      decide(ctx.db, a, b, d)
      return null
    }
  }
}
