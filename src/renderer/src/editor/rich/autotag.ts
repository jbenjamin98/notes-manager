import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import { ReplaceStep } from '@tiptap/pm/transform'
import {
  compileTagVocab,
  emptyTagVocab,
  findTags,
  placeSuggested,
  type CompiledTagVocab,
  type Suggested,
  type TagVocabEntry
} from '@shared/autotag'

/**
 * Writes the missing @ and # as you type: "Tell Matt he likes cats" becomes
 * "Tell @Matt he likes #cats". Only the word you just finished (at a space, punctuation or Enter)
 * is tagged, so existing text never changes by itself. Each tag is its own undo step and a tag you
 * take off is not put back. Words the lists do not know yet go to the small model a moment after
 * you finish the line, and are only tagged if the line is still exactly as it was.
 */
export interface TagSettings {
  enabled: boolean
  ai: boolean
  /** Lowercase words never to tag. */
  ignore: string[]
}

export interface TagHooks {
  suggest(line: string): Promise<Suggested[]>
  learn(names: { name: string; category: Exclude<Suggested['kind'], 'topic'> }[]): Promise<void>
  /** The model tagged something: tell the person (with a way to undo). */
  onTagged(labels: string[]): void
  /** A tag was taken off right after it was written: remember not to put it back. */
  onReject(word: string): void
  /** A shared name was tagged: it is waiting in Review Names. */
  onReview?(word: string): void
  /** A weak guess is shown as a maybe-tag: Tab accepts it, Esc ignores it. */
  onMaybe?(labels: string[]): void
  /** A maybe-tag you accepted with Tab. */
  onAccepted?(labels: string[]): void
}

export interface TagConfig {
  v: CompiledTagVocab
  enabled: boolean
  ai: boolean
  ignore: Set<string>
}
export const tagsOff: TagConfig = { v: emptyTagVocab, enabled: false, ai: false, ignore: new Set() }

export function makeTagConfig(entries: TagVocabEntry[], s: TagSettings): TagConfig {
  return {
    v: compileTagVocab(entries),
    enabled: s.enabled,
    ai: s.ai,
    ignore: new Set(s.ignore.map((w) => w.toLowerCase()))
  }
}

export const BOUNDARY = /^[\s.,;:!?)\]}"'”’»]$/

/** The tag to write for the word that ended `prefix`, or null. Pure: used by the editor and tests. */
export function planTagText(
  prefix: string,
  cfg: TagConfig,
  rejected: ReadonlySet<string> = new Set()
): { from: number; sigil: '@' | '#'; word: string; review: boolean } | null {
  if (!cfg.enabled) return null
  if ((prefix.match(/`/g)?.length ?? 0) % 2 === 1) return null // inside inline code
  if (prefix.lastIndexOf('[') > prefix.lastIndexOf(']')) return null // inside link text
  const ignore = new Set([...cfg.ignore, ...rejected])
  const hit = findTags(prefix, cfg.v, { ignore }).find((h) => h.to === prefix.length)
  return hit
    ? { from: hit.from, sigil: hit.sigil, word: prefix.slice(hit.from, hit.to), review: hit.review }
    : null
}

interface Maybe {
  from: number
  to: number
  sigil: '@' | '#'
  word: string
  kind: Suggested['kind']
}
interface PState {
  cfg: TagConfig
  maybes: Maybe[]
}
const key = new PluginKey<PState>('autotag')
const SET_CFG = 'autotag:cfg'
const ADD_MAYBES = 'autotag:add'
const DROP_MAYBES = 'autotag:drop'
const WRITTEN = 'autotag:written'

/** Is the text block at `$pos` somewhere tags must not be written (code)? */
function plainTextBlock(state: EditorState, pos: number): boolean {
  const $p = state.doc.resolve(pos)
  if ($p.parent.type.spec.code || !$p.parent.isTextblock) return false
  return !$p.marks().some((m) => m.type.name === 'code' || m.type.name === 'link')
}

export function setTagging(view: EditorView, cfg: TagConfig): void {
  view.dispatch(view.state.tr.setMeta(SET_CFG, cfg).setMeta('addToHistory', false))
}

export const AutoTag = Extension.create<{ hooks: () => TagHooks | null }>({
  name: 'autoTag',
  addOptions() {
    return { hooks: () => null }
  },
  addProseMirrorPlugins() {
    const hooks = this.options.hooks
    const rejected = new Set<string>()
    const asked = new Set<string>()
    let last: { pos: number; word: string } | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let view: EditorView | null = null

    const write = (tr: Transaction): Transaction =>
      closeHistory(tr.setMeta(WRITTEN, true)).setMeta('addToHistory', true)

    const cfgOf = (s: EditorState): TagConfig => key.getState(s)?.cfg ?? tagsOff

    /**
     * The tag to write for the word that ends right before `pos` (a boundary character typed there,
     * or the end of the line on Enter). Worked out when the key is pressed, so fast typing cannot
     * shift it; written a moment later once the key has been applied, if the word is still there.
     */
    const planAt = (
      st: EditorState,
      pos: number
    ): { at: number; sigil: '@' | '#'; word: string; review: boolean } | null => {
      if (!st.selection.empty || !plainTextBlock(st, pos)) return null
      const $p = st.doc.resolve(pos)
      const block = $p.parent.textBetween(0, $p.parentOffset, undefined, '\ufffc')
      const plan = planTagText(block, cfgOf(st), rejected)
      return plan
        ? { at: $p.start() + plan.from, sigil: plan.sigil, word: plan.word, review: plan.review }
        : null
    }
    const writeTag = (p: { at: number; sigil: '@' | '#'; word: string; review: boolean }): void => {
      const v = view
      if (!v || v.composing) return
      const st = v.state
      if (p.at + p.word.length > st.doc.content.size) return
      if (st.doc.textBetween(p.at, p.at + p.word.length, undefined, '\ufffc') !== p.word) return
      v.dispatch(write(st.tr.insertText(p.sigil, p.at)))
      last = { pos: p.at, word: p.word }
      if (p.review) hooks()?.onReview?.(p.word)
    }

    const askAi = async (enter: boolean): Promise<void> => {
      const v = view
      const h = hooks()
      if (!v || !h || v.composing) return
      const st = v.state
      const cfg = cfgOf(st)
      if (!cfg.enabled || !st.selection.empty) return
      let pos = st.selection.head
      if (enter) {
        const before = st.doc.resolve(pos).before()
        if (before <= 1) return
        pos = before - 1
      }
      if (!plainTextBlock(st, pos)) return
      const $p = st.doc.resolve(pos)
      const start = $p.start()
      const text = $p.parent.textBetween(0, $p.parent.content.size, undefined, '￼')
      if (text.trim().length < 8 || asked.has(text)) return
      asked.add(text)
      const tags = await h.suggest(text).catch((): Suggested[] => [])
      if (!tags.length) return
      const same = (s: EditorState): boolean => {
        if (start > s.doc.content.size) return false
        const r = s.doc.resolve(Math.min(start, s.doc.content.size))
        return r.parent.isTextblock && r.start() === start && r.parent.textContent === text
      }
      if (!same(v.state)) {
        asked.delete(text)
        return
      }
      const head = v.state.selection.head - start
      const all = placeSuggested(text, tags, { ignore: cfg.ignore }).filter(
        (p) => !(head > p.from && head <= p.to)
      )
      const maybes = all.filter((p) => p.tag.maybe)
      const placed = all.filter((p) => !p.tag.maybe)
      if (maybes.length) {
        v.dispatch(
          v.state.tr
            .setMeta(
              ADD_MAYBES,
              maybes.map((p) => ({
                from: start + p.from,
                to: start + p.to,
                sigil: p.sigil,
                word: p.tag.text,
                kind: p.tag.kind
              }))
            )
            .setMeta('addToHistory', false)
        )
        h.onMaybe?.(maybes.map((p) => `${p.sigil}${p.tag.text}`))
      }
      if (!placed.length) return
      const names = placed
        .filter((p) => p.tag.kind !== 'topic')
        .map((p) => ({
          name: p.tag.text,
          category: p.tag.kind as Exclude<Suggested['kind'], 'topic'>
        }))
      if (names.length) await h.learn(names).catch(() => undefined)
      if (!same(v.state)) return
      let tr = v.state.tr
      // Insert from the end so earlier positions stay valid.
      for (const p of [...placed].sort((a, b) => b.from - a.from))
        tr = tr.insertText(p.sigil, start + p.from)
      v.dispatch(write(tr))
      h.onTagged(placed.map((p) => `${p.sigil}${p.tag.text}`))
    }

    const schedule = (enter: boolean): void => {
      if (timer) clearTimeout(timer)
      if (!cfgOf(view!.state).enabled) return
      timer = setTimeout(() => void askAi(enter), enter ? 300 : 1600)
    }

    const maybesOnLine = (v: EditorView): Maybe[] => {
      const $h = v.state.doc.resolve(v.state.selection.head)
      const from = $h.start()
      const to = $h.end()
      return (key.getState(v.state)?.maybes ?? []).filter((m) => m.from >= from && m.to <= to)
    }

    return [
      new Plugin<PState>({
        key,
        state: {
          init: () => ({ cfg: tagsOff, maybes: [] }),
          apply(tr, value) {
            let { cfg, maybes } = value
            const c = tr.getMeta(SET_CFG) as TagConfig | undefined
            if (c) cfg = c
            if (tr.docChanged) {
              maybes = maybes
                // Typing over a guess withdraws it.
                .filter((m) => {
                  let touched = false
                  tr.mapping.maps.forEach((map, i) => {
                    const rest = tr.mapping.slice(i + 1)
                    map.forEach((a, b) => {
                      const from = rest.map(a, -1)
                      const to = rest.map(b, 1)
                      if (to > m.from && from < m.to) touched = true
                    })
                  })
                  return !touched
                })
                .map((m) => ({
                  ...m,
                  from: tr.mapping.map(m.from, -1),
                  to: tr.mapping.map(m.to, 1)
                }))
              // A sigil we just wrote that was deleted straight away is not written again.
              if (last && !tr.getMeta(WRITTEN)) {
                const pos = last.pos
                let gone = false
                for (const s of tr.steps)
                  if (s instanceof ReplaceStep) {
                    const st = s as unknown as { from: number; to: number; slice: { size: number } }
                    if (st.from === pos && st.to === pos + 1 && st.slice.size === 0) gone = true
                  }
                if (gone) {
                  rejected.add(last.word.toLowerCase())
                  hooks()?.onReject(last.word)
                  last = null
                } else last.pos = tr.mapping.map(last.pos, -1)
              }
            }
            const add = tr.getMeta(ADD_MAYBES) as Maybe[] | undefined
            if (add) maybes = [...maybes, ...add]
            const drop = tr.getMeta(DROP_MAYBES) as ((m: Maybe) => boolean) | undefined
            if (drop) maybes = maybes.filter((m) => !drop(m))
            return { cfg, maybes }
          }
        },
        view(v) {
          view = v
          return {
            destroy() {
              if (timer) clearTimeout(timer)
              view = null
            }
          }
        },
        props: {
          decorations(state) {
            const list = key.getState(state)?.maybes ?? []
            if (!list.length) return null
            return DecorationSet.create(
              state.doc,
              list.map((m) =>
                Decoration.inline(m.from, m.to, {
                  class: 'nm-maybe-tag',
                  title: `Maybe ${m.sigil}${m.word}: Tab tags it, Esc ignores it`
                })
              )
            )
          },
          handleTextInput(v, from, to, text) {
            if (v.composing || text.length !== 1 || !BOUNDARY.test(text) || from !== to)
              return false
            const plan = planAt(v.state, from)
            setTimeout(() => {
              if (plan) writeTag(plan)
              schedule(false)
            }, 0)
            return false
          },
          handleKeyDown(v, e) {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
              const plan = planAt(v.state, v.state.selection.head)
              setTimeout(() => {
                if (plan) writeTag(plan)
                schedule(true)
              }, 0)
              return false
            }
            if (e.key === 'Tab' && !e.shiftKey) {
              const here = maybesOnLine(v)
              if (!here.length) return false
              const head = v.state.selection.head
              const m = here.find((x) => x.to >= head) ?? here[0]
              const names =
                m.kind === 'topic'
                  ? []
                  : [{ name: m.word, category: m.kind as Exclude<Suggested['kind'], 'topic'> }]
              const go = (): void => {
                const cur = key
                  .getState(v.state)
                  ?.maybes.find((x) => x.word === m.word && x.sigil === m.sigil)
                if (!cur) return
                v.dispatch(
                  write(
                    v.state.tr
                      .insertText(m.sigil, cur.from)
                      .setMeta(DROP_MAYBES, (x: Maybe) => x.word === m.word)
                  )
                )
                const h2 = hooks()
                if (h2?.onAccepted) h2.onAccepted([`${m.sigil}${m.word}`])
                else h2?.onTagged([`${m.sigil}${m.word}`])
              }
              const h = hooks()
              if (names.length && h) void h.learn(names).then(go, go)
              else go()
              return true
            }
            if (e.key === 'Escape') {
              const here = maybesOnLine(v)
              if (!here.length) return false
              for (const m of here) hooks()?.onReject(m.word)
              v.dispatch(v.state.tr.setMeta(DROP_MAYBES, (m: Maybe) => here.includes(m)))
              return true
            }
            return false
          }
        }
      })
    ]
  }
})
