/** A task's text is `wording | due:2026-12-01 | priority:High | est:30m` (fields optional). */
export type FieldName = 'due' | 'priority' | 'est'

const KEY: Record<FieldName, RegExp> = {
  due: /^due:/i,
  priority: /^priority:/i,
  est: /^est:/i
}
const ORDER: FieldName[] = ['due', 'priority', 'est']

export function splitFields(text: string): { description: string; fields: string[] } {
  const [description, ...fields] = text.split(/\s+\|\s+/)
  return { description: description ?? '', fields: fields.map((f) => f.trim()).filter(Boolean) }
}

export function readField(text: string, field: FieldName): string | null {
  const f = splitFields(text).fields.find((x) => KEY[field].test(x))
  return f ? f.replace(KEY[field], '') : null
}

/** Set (or clear, with null) one field, keeping the others and a stable order. */
export function writeField(text: string, field: FieldName, value: string | null): string {
  const { description, fields } = splitFields(text)
  const rest = fields.filter((f) => !KEY[field].test(f))
  if (value) rest.push(`${field}:${value}`)
  const rank = (f: string): number => ORDER.findIndex((k) => KEY[k].test(f))
  rest.sort((a, b) => rank(a) - rank(b))
  return [description, ...rest].join(' | ')
}
