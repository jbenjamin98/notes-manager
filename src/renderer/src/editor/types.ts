/**
 * Every formatting action the toolbar offers. Tasks are always yours, so there is no owner field;
 * due date, priority and estimate are written into the task's text as `| due:…` and imported into
 * the task table when the note is saved.
 */
export type EditorCommand =
  | { type: 'wrap'; marker: '**' | '_' | '~~' | '`' | '==' }
  | { type: 'block'; kind: 'code' | 'rule' }
  | { type: 'heading'; level: 0 | 1 | 2 | 3 }
  | { type: 'list'; kind: 'bullet' | 'number' | 'task' | 'quote' }
  | { type: 'link'; url: string | null }
  | { type: 'mention'; name: string }
  | { type: 'field'; field: 'due' | 'priority' | 'est'; value: string | null }
  | {
      type: 'table'
      op: 'insert' | 'addRow' | 'addColumn' | 'deleteRow' | 'deleteColumn' | 'delete'
    }
  | { type: 'undo' }
  | { type: 'redo' }

export interface FormatInfo {
  heading: 0 | 1 | 2 | 3
  list: 'bullet' | 'number' | 'task' | 'quote' | null
  bold: boolean
  italic: boolean
  strike: boolean
  code: boolean
  highlight: boolean
  /** The cursor is on a task (due / priority / estimate buttons apply). */
  onTask: boolean
  /** The cursor is inside a table (row and column buttons apply). */
  inTable: boolean
  /** Current task fields, when on a task. */
  fields: { due: string | null; priority: string | null; est: string | null }
}

export const emptyFormat: FormatInfo = {
  heading: 0,
  list: null,
  bold: false,
  italic: false,
  strike: false,
  code: false,
  highlight: false,
  onTask: false,
  inTable: false,
  fields: { due: null, priority: null, est: null }
}
