import {
  Node,
  InputRule,
  mergeAttributes,
  wrappingInputRule,
  parseIndentedBlocks,
  renderNestedMarkdownContent
} from '@tiptap/core'

/**
 * Task lists as the app writes them: `- [ ] wording ^id`, `[x]` done, `[-]` canceled. The `^id`
 * ties the line to its row in the task table, so it is an attribute of the item (shown as a small
 * tag), not text you can break by typing next to it.
 */
export type TaskState = 'open' | 'done' | 'canceled'

export interface TaskMeta {
  status: 'open' | 'completed' | 'canceled'
  stage: 'todo' | 'doing' | 'review' | 'blocked'
}
export type TaskColumn = 'todo' | 'doing' | 'review' | 'blocked' | 'done' | 'canceled'

export const COLUMN_LABEL: Record<TaskColumn, string> = {
  todo: 'To do',
  doing: 'In progress',
  review: 'In review',
  blocked: 'Blocked',
  done: 'Done',
  canceled: 'Closed (canceled)'
}

export const columnOf = (m: TaskMeta): TaskColumn =>
  m.status === 'completed' ? 'done' : m.status === 'canceled' ? 'canceled' : m.stage

interface ItemData {
  indentLevel: number
  mainContent: string
  state: TaskState
  id: string | null
}
/** The slice of marked's lexer the list parser uses. */
interface Lexer {
  inlineTokens(src: string): unknown[]
  blockTokens(src: string): unknown[]
}
type Cfg = Parameters<typeof parseIndentedBlocks>[1]

const ITEM = /^(\s*)([-+*])\s+\[([ xX-])\]\s+(.*)$/
const ID = /\s\^([A-Za-z0-9]{4,12})\s*$/

export interface TaskOptions {
  /** Table row for a task id, if the index knows it yet. */
  getMeta: (id: string) => TaskMeta | undefined
  /** The status tag was changed. */
  onColumn: (id: string, column: TaskColumn) => void
  /** Called when the checkbox is clicked in the editor. */
  HTMLAttributes: Record<string, unknown>
}

export interface TaskStorage {
  views: Set<() => void>
}

const stateOf = (ch: string): TaskState => (ch === '-' ? 'canceled' : ch === ' ' ? 'open' : 'done')

export const TaskList = Node.create({
  name: 'taskList',
  group: 'block list',
  content: 'taskItem+',
  addOptions() {
    return { HTMLAttributes: {} }
  },
  parseHTML() {
    return [{ tag: 'ul[data-type="taskList"]', priority: 51 }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'ul',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { 'data-type': 'taskList' }),
      0
    ]
  },
  parseMarkdown: (token, h) => h.createNode('taskList', {}, h.parseChildren(token.items || [])),
  renderMarkdown: (node, h) => (node.content ? h.renderChildren(node.content, '\n') : ''),
  markdownOptions: { indentsContent: true },
  markdownTokenizer: {
    name: 'taskList',
    level: 'block',
    start(src: string) {
      const i = src.match(/^\s*[-+*]\s+\[[ xX-]\]\s+/)?.index
      return i !== undefined ? i : -1
    },
    tokenize(src: string, _tokens: unknown, lexer: Lexer) {
      const cfg = (): Cfg => ({
        itemPattern: ITEM,
        extractItemData: (m: RegExpMatchArray) => {
          const idm = ID.exec(' ' + m[4])
          const text = idm ? (' ' + m[4]).replace(ID, '').trim() : m[4]
          return {
            indentLevel: m[1].length,
            mainContent: text,
            state: stateOf(m[3]),
            id: idm?.[1] ?? null
          }
        },
        createToken: (d: ItemData, nestedTokens?: unknown[]) => ({
          type: 'taskItem',
          raw: '',
          mainContent: d.mainContent,
          indentLevel: d.indentLevel,
          state: d.state,
          id: d.id,
          text: d.mainContent,
          tokens: lexer.inlineTokens(d.mainContent),
          nestedTokens
        }),
        customNestedParser: nested
      })
      const nested = (content: string): unknown[] => {
        const r = parseIndentedBlocks(content, cfg(), lexer)
        if (r) {
          const token = { type: 'taskList', raw: r.raw, items: r.items }
          const rest = content.slice(r.raw.length)
          return rest.trim() ? [token, ...lexer.blockTokens(rest)] : [token]
        }
        return lexer.blockTokens(content)
      }
      const r = parseIndentedBlocks(src, cfg(), lexer)
      if (!r) return undefined
      return { type: 'taskList', raw: r.raw, items: r.items }
    }
  },
  addCommands() {
    return {
      toggleTaskList:
        () =>
        ({ commands }) =>
          commands.toggleList('taskList', 'taskItem')
    }
  },
  addKeyboardShortcuts() {
    return { 'Mod-Shift-9': () => this.editor.commands.toggleTaskList() }
  }
})

export const TaskItem = Node.create<TaskOptions, TaskStorage>({
  name: 'taskItem',
  content: 'paragraph block*',
  defining: true,
  addOptions() {
    return { getMeta: () => undefined, onColumn: () => undefined, HTMLAttributes: {} }
  },
  addStorage() {
    return { views: new Set() }
  },
  addAttributes() {
    return {
      state: {
        default: 'open',
        keepOnSplit: false,
        parseHTML: (el) => (el.getAttribute('data-state') as TaskState) || 'open',
        renderHTML: (a) => ({ 'data-state': a.state })
      },
      id: {
        default: null,
        keepOnSplit: false,
        parseHTML: (el) => el.getAttribute('data-id'),
        renderHTML: (a) => (a.id ? { 'data-id': a.id } : {})
      }
    }
  },
  parseHTML() {
    return [
      {
        tag: 'li[data-type="taskItem"]',
        priority: 51,
        contentElement: (el) => el.querySelector('div.nm-task-body') ?? el
      }
    ]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'li',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { 'data-type': 'taskItem' }),
      ['div', { class: 'nm-task-body' }, 0]
    ]
  },
  parseMarkdown: (token, h) => {
    const content = [
      h.createNode('paragraph', {}, token.tokens?.length ? h.parseInline(token.tokens) : [])
    ]
    if (token.nestedTokens?.length) content.push(...h.parseChildren(token.nestedTokens))
    return h.createNode('taskItem', { state: token.state ?? 'open', id: token.id ?? null }, content)
  },
  renderMarkdown: (node, h) => {
    const ch = node.attrs?.state === 'done' ? 'x' : node.attrs?.state === 'canceled' ? '-' : ' '
    const out = renderNestedMarkdownContent(node, h, `- [${ch}] `, undefined, {
      indentMainContent: true
    })
    if (!node.attrs?.id) return out
    const [first, ...rest] = out.split('\n')
    return [`${first} ^${node.attrs.id}`, ...rest].join('\n')
  },
  addInputRules() {
    return [
      // "- " has already made a bullet; "[ ] " after it turns that bullet into a task.
      new InputRule({
        find: /^\[([ xX-])?\]\s$/,
        handler: ({ state, range, chain }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.node(-2)?.type.name !== 'bulletList') return null
          const ch = state.doc.textBetween(range.from, range.to).charAt(1)
          chain().deleteRange(range).toggleList('taskList', 'taskItem').run()
          if (ch === 'x' || ch === 'X' || ch === '-')
            chain()
              .command(({ tr, state: st }) => {
                const { $from: f } = st.selection
                for (let d = f.depth; d > 0; d--)
                  if (f.node(d).type.name === 'taskItem')
                    tr.setNodeMarkup(f.before(d), undefined, {
                      ...f.node(d).attrs,
                      state: ch === '-' ? 'canceled' : 'done'
                    })
                return true
              })
              .run()
          return undefined
        }
      }),
      wrappingInputRule({
        find: /^\s*(\[([( |x-])?\])\s$/,
        type: this.type,
        getAttributes: (m) => ({
          state: m[2] === 'x' ? 'done' : m[2] === '-' ? 'canceled' : 'open'
        })
      })
    ]
  },
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
      'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
      Tab: () => this.editor.commands.sinkListItem(this.name)
    }
  },
  addNodeView() {
    const { storage, options, editor } = this
    return ({ node: initial, getPos }) => {
      let node = initial
      const li = document.createElement('li')
      li.dataset.type = 'taskItem'
      const box = document.createElement('button')
      box.type = 'button'
      box.contentEditable = 'false'
      box.className = 'nm-task-box'
      box.addEventListener('mousedown', (e) => e.preventDefault())
      box.addEventListener('click', () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined
        if (pos === undefined || !editor.isEditable) return
        const next: TaskState =
          node.attrs.state === 'done' ? 'open' : node.attrs.state === 'canceled' ? 'open' : 'done'
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, state: next })
        )
      })
      const body = document.createElement('div')
      body.className = 'nm-task-body'
      const tag = document.createElement('span')
      tag.contentEditable = 'false'
      tag.className = 'nm-task-tag'
      li.append(box, body, tag)

      const render = (): void => {
        const st = node.attrs.state as TaskState
        li.dataset.state = st
        box.setAttribute('role', 'checkbox')
        box.setAttribute('aria-checked', st === 'done' ? 'true' : 'false')
        box.setAttribute(
          'aria-label',
          st === 'done' ? 'Done' : st === 'canceled' ? 'Canceled' : 'Not done'
        )
        box.textContent = st === 'done' ? '✓' : st === 'canceled' ? '–' : ''
        tag.textContent = ''
        const id = node.attrs.id as string | null
        if (!id) return
        const meta = options.getMeta(id)
        if (meta) {
          const sel = document.createElement('select')
          sel.className = 'nm-task-status'
          sel.setAttribute('aria-label', 'Status')
          const cur = columnOf(meta)
          for (const k of Object.keys(COLUMN_LABEL) as TaskColumn[]) {
            const o = document.createElement('option')
            o.value = k
            o.textContent = COLUMN_LABEL[k]
            o.selected = k === cur
            sel.append(o)
          }
          sel.dataset.column = cur
          sel.addEventListener('change', () => options.onColumn(id, sel.value as TaskColumn))
          tag.append(sel)
        }
        const idEl = document.createElement('span')
        idEl.className = 'nm-task-id'
        idEl.textContent = `^${id}`
        tag.append(idEl)
      }
      render()
      storage.views.add(render)
      return {
        dom: li,
        contentDOM: body,
        update: (n) => {
          if (n.type !== node.type) return false
          node = n
          render()
          return true
        },
        destroy: () => storage.views.delete(render)
      }
    }
  }
})
