import { mergeAttributes, type AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import { TaskItem, TaskList, type TaskColumn, type TaskMeta } from './tasks'

/**
 * Notes stay plain Markdown on disk. The editor edits the body; the frontmatter (the note's id,
 * title, date...) is kept aside, untouched, and put back in front on the way out.
 */
const FM = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)*/

export function splitFrontmatter(text: string): { front: string; body: string } {
  const m = FM.exec(text)
  return m ? { front: m[0], body: text.slice(m[0].length) } : { front: '', body: text }
}

/** The editor's Markdown, tidied: no runs of blank lines (outside code), one final newline. */
export function tidy(md: string): string {
  let fenced = false
  let blank = 0
  const out: string[] = []
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    blank = line.trim() === '' ? blank + 1 : 0
    if (!fenced && blank > 1) continue
    out.push(line)
  }
  return out.join('\n').replace(/\s+$/, '') + '\n'
}

export const joinFrontmatter = (front: string, body: string): string => front + tidy(body)

/** Where images live: the vault's attachments folder, referenced from a note by a relative path. */
export const ASSET_SCHEME = 'nm-asset'

/** `../../attachments/a.png` written in the note at `notes/2026/x.md` -> `attachments/a.png`. */
export function vaultPath(notePath: string, src: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return null
  const parts = notePath.split('/').slice(0, -1)
  for (const seg of decodeURI(src).split('/')) {
    if (seg === '..') parts.pop()
    else if (seg && seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

/** The note-relative path for a vault file (`attachments/a.png`), as written in the Markdown. */
export function relativeFrom(notePath: string, vaultRel: string): string {
  const up = notePath.split('/').length - 1
  return `${'../'.repeat(up)}${vaultRel}`.replace(/ /g, '%20')
}

export interface RichOptions {
  placeholder: string
  notePath: () => string
  getMeta: (id: string) => TaskMeta | undefined
  onColumn: (id: string, c: TaskColumn) => void
}

export function richExtensions(o: RichOptions): AnyExtension[] {
  const NoteImage = Image.extend({
    renderHTML({ HTMLAttributes }) {
      const src = String(HTMLAttributes.src ?? '')
      const rel = vaultPath(o.notePath(), src)
      return [
        'img',
        mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
          src: rel
            ? `${ASSET_SCHEME}://vault/${rel.split('/').map(encodeURIComponent).join('/')}`
            : src,
          'data-md-src': src
        })
      ]
    },
    addAttributes() {
      return {
        ...this.parent?.(),
        src: {
          default: null,
          // Pasted from inside the editor: go back to the path the Markdown uses.
          parseHTML: (el) => el.getAttribute('data-md-src') ?? el.getAttribute('src')
        }
      }
    }
  })
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: {
        openOnClick: false,
        autolink: false,
        // nm://src/<id> links go back to where a task or fact came from.
        isAllowedUri: (url, ctx) => ctx.defaultValidate(url) || url.startsWith('nm://')
      }
    }),
    Markdown,
    TableKit.configure({ table: { resizable: false } }),
    NoteImage.configure({ inline: false, allowBase64: false }),
    Highlight,
    TaskList,
    TaskItem.configure({ getMeta: o.getMeta, onColumn: o.onColumn }),
    Placeholder.configure({ placeholder: o.placeholder })
  ]
}
