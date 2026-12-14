// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import {
  joinFrontmatter,
  richExtensions,
  splitFrontmatter,
  vaultPath,
  relativeFrom,
  tidy
} from './markdownIO'

function roundTrip(md: string): string {
  const ed = new Editor({
    element: document.createElement('div'),
    extensions: richExtensions({
      placeholder: '',
      notePath: () => 'notes/2026/n.md',
      getMeta: () => undefined,
      onColumn: () => undefined
    }),
    content: md,
    contentType: 'markdown'
  })
  const out = ed.getMarkdown()
  ed.destroy()
  return out
}

describe('markdown round trip', () => {
  it('keeps task lines: checkbox state, wording, fields and ^id', () => {
    const md = [
      '- [ ] Verify firewall | due:2026-12-01 ^tabc123',
      '- [x] Done thing ^tdef456',
      '- [-] Canceled one ^tzzz999',
      '- [ ] No id yet'
    ].join('\n')
    expect(roundTrip(md).trim()).toBe(md)
  })

  it('keeps nested tasks and plain lists', () => {
    const md = [
      '- [ ] Parent ^t111111',
      '  - [x] Child ^t222222',
      '',
      '- plain',
      '  - nested',
      '',
      '1. one',
      '2. two'
    ].join('\n')
    const out = roundTrip(md)
    expect(out).toContain('- [ ] Parent ^t111111')
    expect(out).toContain('  - [x] Child ^t222222')
    expect(out).toContain('- plain')
    expect(out).toContain('1. one')
  })

  it('keeps headings, emphasis, highlight, code blocks, rules, quotes and links', () => {
    const md = [
      '# Title',
      '',
      'Some **bold** and *it* and ==hi== and `code` and ~~gone~~',
      '',
      '```js',
      'const a = 1',
      '```',
      '',
      '---',
      '',
      '> quote',
      '',
      '[Chat · Priya](nm://src/abc12345) and [site](https://example.com)'
    ].join('\n')
    expect(roundTrip(md).trim()).toBe(md)
  })

  it('keeps tables and images', () => {
    const md = [
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '![shot](../../attachments/a.png)'
    ].join('\n')
    const out = roundTrip(md)
    expect(out).toContain('| A')
    expect(out).toMatch(/\| 1\s+\| 2\s+\|/)
    expect(out).toContain('![shot](../../attachments/a.png)')
  })

  it('does not escape the characters notes use', () => {
    const md = 'Tell @Matt about #cats | really now ^caret'
    expect(roundTrip(md).trim()).toBe(md)
  })
})

describe('frontmatter and paths', () => {
  it('keeps the blank line after frontmatter and ends with one newline', () => {
    const t = '---\nid: "X"\n---\n\n# H\n\ntext\n'
    const s = splitFrontmatter(t)
    expect(joinFrontmatter(s.front, s.body + '\n\n\n')).toBe(t)
    expect(tidy('a\n\n\n\nb\n\n```\nx\n\n\ny\n```\n')).toBe('a\n\nb\n\n```\nx\n\n\ny\n```\n')
  })
  it('splits and rejoins frontmatter exactly', () => {
    const t = '---\nid: "X"\ntitle: "T"\n---\n\nBody\n'
    const { front, body } = splitFrontmatter(t)
    expect(front + body).toBe(t)
    expect(body).toBe('Body\n')
    expect(splitFrontmatter('no front').front).toBe('')
  })
  it('resolves note-relative image paths against the vault', () => {
    expect(vaultPath('notes/2026/n.md', '../../attachments/a%20b.png')).toBe('attachments/a b.png')
    expect(vaultPath('notes/2026/n.md', 'https://x/y.png')).toBeNull()
    expect(relativeFrom('notes/2026/n.md', 'attachments/a b.png')).toBe(
      '../../attachments/a%20b.png'
    )
  })
})
