/** One short line goes in as a task; anything longer or with several lines is kept as a note. */
export const guessKind = (t: string): 'task' | 'note' =>
  t.trim().length > 0 && t.trim().length <= 140 && !t.includes('\n') ? 'task' : 'note'
