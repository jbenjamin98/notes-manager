import { describe, expect, it } from 'vitest'
import { makeTagConfig, planTagText, type TagSettings } from './autotag'

const entries = [
  { name: 'Matt Rowe', category: 'person', terms: ['Matt Rowe', 'Matt'], exact: true },
  { name: 'Sarah Chen', category: 'person', terms: ['Sarah Chen', 'Sarah'], exact: false },
  { name: 'cats', category: 'topic', terms: ['cats'], exact: false }
]
const on: TagSettings = { enabled: true, ai: false, ignore: [] }
const run = (prefix: string, s: TagSettings = on, rejected = new Set<string>()): string => {
  const p = planTagText(prefix, makeTagConfig(entries, s), rejected)
  return p ? prefix.slice(0, p.from) + p.sigil + prefix.slice(p.from) : prefix
}

describe('tagging the word you just finished typing', () => {
  it('tags a known name and a topic', () => {
    expect(run('Tell Matt')).toBe('Tell @Matt')
    expect(run('Tell @Matt he likes cats')).toBe('Tell @Matt he likes #cats')
  })
  it('only tags the word that just ended', () => {
    expect(run('Sarah and Matt are here')).toBe('Sarah and Matt are here')
    expect(run('Sarah and Matt')).toBe('Sarah and @Matt')
  })
  it('tags a multi-word name', () => {
    expect(run('Ask Sarah Chen')).toBe('Ask @Sarah Chen')
  })
  it('leaves code and link text alone', () => {
    expect(run('Run `matt')).toBe('Run `matt')
    expect(run('See [matt')).toBe('See [matt')
  })
  it('does nothing when off, for rejected words, a half-typed word, or an already tagged one', () => {
    expect(run('Tell Matt', { ...on, enabled: false })).toBe('Tell Matt')
    expect(run('Tell Matt', { ...on, ignore: ['matt'] })).toBe('Tell Matt')
    expect(run('Tell Matt', on, new Set(['matt']))).toBe('Tell Matt')
    expect(run('Tell Mat')).toBe('Tell Mat')
    expect(run('Tell @Matt')).toBe('Tell @Matt')
    expect(run('about #cats')).toBe('about #cats')
  })
})
