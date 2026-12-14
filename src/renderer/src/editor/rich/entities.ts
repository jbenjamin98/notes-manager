import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { VocabEntry } from '@shared/contract'

/** Known names (people, accounts, systems) are underlined by type while you write. */
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const BOUND_L = '(?<![\\p{L}\\p{N}_])'
const BOUND_R = '(?![\\p{L}\\p{N}_])'

interface Compiled {
  ci: RegExp | null
  exact: RegExp | null
  byTerm: Map<string, VocabEntry>
}
const none: Compiled = { ci: null, exact: null, byTerm: new Map() }

export function compileVocab(v: VocabEntry[]): Compiled {
  const byTerm = new Map<string, VocabEntry>()
  const ci: string[] = []
  const exact: string[] = []
  for (const e of v)
    for (const t of e.terms) {
      if (t.trim().length < 2) continue
      byTerm.set(e.exact ? t : t.toLowerCase(), e)
      ;(e.exact ? exact : ci).push(t)
    }
  const build = (terms: string[], flags: string): RegExp | null =>
    terms.length
      ? new RegExp(
          `${BOUND_L}(?:${terms
            .sort((a, b) => b.length - a.length)
            .map(esc)
            .join('|')})${BOUND_R}`,
          flags
        )
      : null
  return { ci: build(ci, 'giu'), exact: build(exact, 'gu'), byTerm }
}

const LABEL: Record<string, string> = {
  person: 'Person',
  customer: 'Account',
  system: 'System',
  topic: 'Topic'
}

/** Ranges (offsets into `text`) of known names: longest first, no overlaps. */
export function findEntities(
  text: string,
  v: Compiled
): { from: number; to: number; e: VocabEntry }[] {
  const found: { from: number; to: number; e: VocabEntry }[] = []
  for (const [re, exact] of [
    [v.ci, false],
    [v.exact, true]
  ] as const) {
    if (!re) continue
    for (const m of text.matchAll(re)) {
      const e = v.byTerm.get(exact ? m[0] : m[0].toLowerCase())
      if (e) found.push({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length, e })
    }
  }
  found.sort((a, b) => a.from - b.from || b.to - a.to)
  const out: typeof found = []
  let last = -1
  for (const f of found) {
    if (f.from < last) continue
    last = f.to
    out.push(f)
  }
  return out
}

const key = new PluginKey<Compiled>('entities')

export function setVocabulary(view: EditorView, v: VocabEntry[]): void {
  view.dispatch(view.state.tr.setMeta(key, compileVocab(v)).setMeta('addToHistory', false))
}

export const EntityMarks = Extension.create<{ onOpen: (id: string) => void }>({
  name: 'entityMarks',
  addOptions() {
    return { onOpen: () => undefined }
  },
  addProseMirrorPlugins() {
    const open = this.options.onOpen
    let cache: { doc: unknown; vocab: Compiled; set: DecorationSet } | null = null
    return [
      new Plugin<Compiled>({
        key,
        state: {
          init: () => none,
          apply: (tr, v) => (tr.getMeta(key) as Compiled | undefined) ?? v
        },
        props: {
          decorations(state) {
            const v = key.getState(state) ?? none
            if (!v.ci && !v.exact) return null
            if (cache && cache.doc === state.doc && cache.vocab === v) return cache.set
            const decos: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (node.type.spec.code) return false
              if (!node.isTextblock) return true
              const text = node.textBetween(0, node.content.size, undefined, '￼')
              const start = pos + 1
              for (const f of findEntities(text, v)) {
                // A word that already has its @ or # is underlined together with the sigil.
                const tagged = f.from > 0 && /[@#]/.test(text[f.from - 1])
                decos.push(
                  Decoration.inline(start + f.from - (tagged ? 1 : 0), start + f.to, {
                    class: `nm-ent nm-ent-${f.e.category}`,
                    'data-ent': f.e.id,
                    title: `${f.e.name} · ${LABEL[f.e.category] ?? f.e.category} (Ctrl+click to open)`
                  })
                )
              }
              return false
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, vocab: v, set }
            return set
          },
          handleDOMEvents: {
            mousedown(_v, e) {
              if (!(e.ctrlKey || e.metaKey)) return false
              const id = (e.target as HTMLElement).closest('[data-ent]')?.getAttribute('data-ent')
              if (!id) return false
              e.preventDefault()
              open(id)
              return true
            }
          }
        }
      })
    ]
  }
})
