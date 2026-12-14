import type { Editor } from '@tiptap/core'
import type { EditorCommand, FormatInfo } from '../types'
import { readField, writeField } from './fields'

const CHAIN = (e: Editor): ReturnType<Editor['chain']> => e.chain().focus()

/** Apply a toolbar action. */
export function run(editor: Editor, cmd: EditorCommand): void {
  const c = CHAIN(editor)
  switch (cmd.type) {
    case 'undo':
      return void c.undo().run()
    case 'redo':
      return void c.redo().run()
    case 'wrap':
      switch (cmd.marker) {
        case '**':
          return void c.toggleBold().run()
        case '_':
          return void c.toggleItalic().run()
        case '~~':
          return void c.toggleStrike().run()
        case '`':
          return void c.toggleCode().run()
        case '==':
          return void c.toggleHighlight().run()
      }
      return
    case 'block':
      return void (cmd.kind === 'code' ? c.toggleCodeBlock().run() : c.setHorizontalRule().run())
    case 'heading':
      return void (cmd.level === 0
        ? c.setParagraph().run()
        : c.toggleHeading({ level: cmd.level }).run())
    case 'list':
      return void (cmd.kind === 'bullet'
        ? c.toggleBulletList().run()
        : cmd.kind === 'number'
          ? c.toggleOrderedList().run()
          : cmd.kind === 'task'
            ? c.toggleList('taskList', 'taskItem').run()
            : c.toggleBlockquote().run())
    case 'link':
      return void (cmd.url
        ? c.extendMarkRange('link').setLink({ href: cmd.url }).run()
        : c.extendMarkRange('link').unsetLink().run())
    case 'mention': {
      return void c.insertContent(`@${cmd.name} `).run()
    }
    case 'table':
      switch (cmd.op) {
        case 'insert':
          return void c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
        case 'addRow':
          return void c.addRowAfter().run()
        case 'addColumn':
          return void c.addColumnAfter().run()
        case 'deleteRow':
          return void c.deleteRow().run()
        case 'deleteColumn':
          return void c.deleteColumn().run()
        case 'delete':
          return void c.deleteTable().run()
      }
      return
    case 'field': {
      const found = currentTask(editor)
      if (!found) return
      const para = found.paragraph
      const next = writeField(para.node.textContent, cmd.field, cmd.value)
      const from = para.pos + 1
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          const to = from + para.node.content.size
          if (next) tr.replaceWith(from, to, editor.schema.text(next))
          else tr.delete(from, to)
          return true
        })
        .run()
    }
  }
}

/** The task item around the cursor and its first paragraph. */
export function currentTask(
  editor: Editor
): { paragraph: { node: import('@tiptap/pm/model').Node; pos: number }; id: string | null } | null {
  const { $from } = editor.state.selection
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d)
    if (n.type.name === 'taskItem') {
      const pos = $from.before(d) + 1
      return { paragraph: { node: n.firstChild!, pos }, id: (n.attrs.id as string | null) ?? null }
    }
  }
  return null
}

export function describe(editor: Editor): FormatInfo {
  const a = (n: string, at?: Record<string, unknown>): boolean => editor.isActive(n, at)
  const task = currentTask(editor)
  const text = task?.paragraph.node.textContent ?? ''
  return {
    heading: a('heading', { level: 1 })
      ? 1
      : a('heading', { level: 2 })
        ? 2
        : a('heading', { level: 3 })
          ? 3
          : 0,
    list: task
      ? 'task'
      : a('bulletList')
        ? 'bullet'
        : a('orderedList')
          ? 'number'
          : a('blockquote')
            ? 'quote'
            : null,
    bold: a('bold'),
    italic: a('italic'),
    strike: a('strike'),
    code: a('code'),
    highlight: a('highlight'),
    onTask: !!task,
    inTable: a('table'),
    fields: {
      due: readField(text, 'due'),
      priority: readField(text, 'priority'),
      est: readField(text, 'est')
    }
  }
}
