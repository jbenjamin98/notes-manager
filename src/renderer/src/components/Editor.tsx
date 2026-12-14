import { useEffect, useRef } from 'react'
import { Editor as TipTap, Extension } from '@tiptap/core'
import type { TaskRow, VocabEntry } from '@shared/contract'
import type { TagVocabEntry } from '@shared/autotag'
import {
  AutoTag,
  makeTagConfig,
  setTagging,
  type TagHooks,
  type TagSettings
} from '../editor/rich/autotag'
import { EntityMarks, setVocabulary } from '../editor/rich/entities'
import {
  joinFrontmatter,
  relativeFrom,
  richExtensions,
  splitFrontmatter
} from '../editor/rich/markdownIO'
import { describe as describeFormat, run as runCommand } from '../editor/rich/commands'
import type { TaskColumn, TaskMeta } from '../editor/rich/tasks'
import type { EditorCommand, FormatInfo } from '../editor/types'

export interface EditorHandle {
  getText(): string
  /** Replace the whole document (the note changed on disk). */
  setText(text: string): void
  focus(): void
  /** Names to recognise and underline as the user writes (people, accounts, systems). */
  setVocab(v: VocabEntry[]): void
  /** Everything that can be auto-tagged, and the settings, so `@` and `#` are written as you type. */
  setTagging(entries: TagVocabEntry[], settings: TagSettings): void
  /** The note's tasks as the index has them, for the status tag on each task. */
  setTaskMeta(rows: TaskRow[]): void
  /** Apply a toolbar action (bold, list, table, task field...). */
  exec(cmd: EditorCommand): void
  /** Save an image into the vault and put it in the note at the cursor. */
  insertImage(file: File): Promise<void>
}

interface Props {
  /** Changing `docKey` remounts the editor with a fresh `initial`. */
  docKey: string
  initial: string
  /** The note's path in the vault: images are written relative to it. */
  notePath: string
  onChange: (text: string) => void
  onSave: () => void
  onOpenEntity: (id: string) => void
  /** A "from Chat · Priya" link in the note was clicked. */
  onOpenSource?: (insightId: string) => void
  /** Called whenever the cursor moves, so the toolbar can show what is active. */
  onFormat?: (i: FormatInfo) => void
  /** The status tag on a task was changed. */
  onTaskColumn?: (id: string, column: TaskColumn) => void
  /** Store an image file in the vault; resolves to its vault path (attachments/...). */
  saveImage?: (file: File) => Promise<string | null>
  handleRef: React.MutableRefObject<EditorHandle | null>
  /** Look up new topics and names, and report tags the model wrote. */
  tagHooks?: TagHooks
}

const imageFiles = (list: FileList | null | undefined): File[] =>
  [...(list ?? [])].filter((f) => f.type.startsWith('image/'))

export default function Editor({
  docKey,
  initial,
  notePath,
  onChange,
  onSave,
  onOpenEntity,
  onOpenSource,
  onFormat,
  onTaskColumn,
  saveImage,
  handleRef,
  tagHooks
}: Props): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const cb = useRef({
    onChange,
    onSave,
    onOpenEntity,
    onOpenSource,
    onFormat,
    onTaskColumn,
    saveImage,
    tagHooks,
    notePath
  })
  useEffect(() => {
    cb.current = {
      onChange,
      onSave,
      onOpenEntity,
      onOpenSource,
      onFormat,
      onTaskColumn,
      saveImage,
      tagHooks,
      notePath
    }
  })

  useEffect(() => {
    if (!host.current) return
    const split = splitFrontmatter(initial)
    let front = split.front
    let meta = new Map<string, TaskMeta>()
    let loaded = false

    const keys = Extension.create({
      name: 'noteKeys',
      addKeyboardShortcuts() {
        return { 'Mod-s': () => (cb.current.onSave(), true) }
      }
    })

    const editor = new TipTap({
      element: host.current,
      extensions: [
        ...richExtensions({
          placeholder: 'Start writing…  Type - [ ] for a task, or paste an image.',
          notePath: () => cb.current.notePath,
          getMeta: (id) => meta.get(id),
          onColumn: (id, c) => cb.current.onTaskColumn?.(id, c)
        }),
        keys,
        EntityMarks.configure({ onOpen: (id) => cb.current.onOpenEntity(id) }),
        AutoTag.configure({ hooks: () => cb.current.tagHooks ?? null })
      ],
      content: split.body,
      contentType: 'markdown',
      editorProps: {
        attributes: { class: 'nm-prose', spellcheck: 'true' },
        handleClick: (_v, _pos, e) => {
          const a = (e.target as HTMLElement).closest('a')
          const href = a?.getAttribute('href') ?? ''
          const src = /^nm:\/\/src\/([0-9a-fA-F-]{8,40})$/.exec(href)?.[1]
          if (src && cb.current.onOpenSource) {
            e.preventDefault()
            cb.current.onOpenSource(src)
            return true
          }
          if (a && /^https?:/i.test(href) && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            window.open(href, '_blank')
            return true
          }
          return false
        },
        handlePaste: (_v, e) => {
          const files = imageFiles(e.clipboardData?.files)
          if (!files.length || !cb.current.saveImage) return false
          e.preventDefault()
          for (const f of files) void handle.insertImage(f)
          return true
        },
        handleDrop: (_v, e) => {
          const files = imageFiles((e as DragEvent).dataTransfer?.files)
          if (!files.length || !cb.current.saveImage) return false
          e.preventDefault()
          for (const f of files) void handle.insertImage(f)
          return true
        }
      },
      onUpdate: ({ editor: ed, transaction }) => {
        cb.current.onFormat?.(describeFormat(ed))
        if (!loaded || transaction.getMeta('external')) return
        cb.current.onChange(joinFrontmatter(front, ed.getMarkdown()))
      },
      onSelectionUpdate: ({ editor: ed }) => cb.current.onFormat?.(describeFormat(ed))
    })
    loaded = true

    const handle: EditorHandle = {
      setVocab: (v) => setVocabulary(editor.view, v),
      setTagging: (entries, settings) => setTagging(editor.view, makeTagConfig(entries, settings)),
      setTaskMeta: (rows) => {
        meta = new Map(rows.map((r) => [r.id, { status: r.status, stage: r.stage }]))
        for (const refresh of (editor.storage as { taskItem?: { views: Set<() => void> } }).taskItem
          ?.views ?? [])
          refresh()
      },
      exec: (cmd) => runCommand(editor, cmd),
      getText: () => joinFrontmatter(front, editor.getMarkdown()),
      setText: (text) => {
        if (text === joinFrontmatter(front, editor.getMarkdown())) return
        const s = splitFrontmatter(text)
        front = s.front
        const { from } = editor.state.selection
        editor.commands.setContent(s.body, { contentType: 'markdown', emitUpdate: false })
        editor.commands.setTextSelection(Math.min(from, editor.state.doc.content.size - 1))
      },
      focus: () => void editor.commands.focus('end', { scrollIntoView: true }),
      insertImage: async (file) => {
        const rel = await cb.current.saveImage?.(file)
        if (!rel) return
        editor
          .chain()
          .focus()
          .setImage({
            src: relativeFrom(cb.current.notePath, rel),
            alt: file.name.replace(/\.[^.]+$/, '')
          })
          .run()
      }
    }
    handleRef.current = handle
    return () => {
      handleRef.current = null
      editor.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey])

  return <div ref={host} className="nm-editor" />
}
