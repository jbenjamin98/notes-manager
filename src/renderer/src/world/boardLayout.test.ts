import { describe, expect, it } from 'vitest'
import type { TaskItem } from '@shared/contract'
import { BOARD, columnX, placeCards, stageAt } from './boardLayout'

const task = (id: string, over: Partial<TaskItem> = {}): TaskItem =>
  ({
    id,
    description: id,
    owner: 'Me',
    isMine: true,
    due: null,
    priority: null,
    estMinutes: null,
    status: 'open',
    stage: 'todo',
    autoOwner: false,
    autoDue: false,
    sourceId: null,
    sourceLabel: null,
    since: '2026-12-01',
    completedAt: null,
    notePath: 'n.md',
    noteTitle: 'n',
    ...over
  }) as TaskItem

describe('3D task board layout', () => {
  it('sorts columns by priority, puts blocked on the shelf and counts the closed', () => {
    const { cards, closed } = placeCards(
      [
        task('low', { priority: 'Low' }),
        task('high', { priority: 'High' }),
        task('stuck', { stage: 'blocked' }),
        task('gone', { status: 'canceled' }),
        task('doing', { stage: 'doing' })
      ],
      new Date('2026-12-14')
    )
    const todo = cards.filter((c) => c.zone === 'todo')
    expect(todo.map((c) => c.id)).toEqual(['high', 'low'])
    expect(todo[0].y).toBeGreaterThan(todo[1].y)
    expect(cards.find((c) => c.id === 'stuck')?.zone).toBe('blocked')
    expect(cards.find((c) => c.id === 'doing')?.zone).toBe('doing')
    expect(cards.find((c) => c.id === 'gone')).toBeUndefined()
    expect(closed).toBe(1)
  })

  it('shows a count instead of more cards than fit, and hides old finished work', () => {
    const many = Array.from({ length: 9 }, (_, i) => task('t' + i))
    const old = task('old', { status: 'completed', completedAt: '2026-10-01' })
    const fresh = task('fresh', { status: 'completed', completedAt: '2026-12-12' })
    const { cards, overflow } = placeCards([...many, old, fresh], new Date('2026-12-14'))
    expect(cards.filter((c) => c.zone === 'todo')).toHaveLength(BOARD.perColumn - 1)
    expect(overflow).toEqual([
      expect.objectContaining({ zone: 'todo', count: many.length - (BOARD.perColumn - 1) })
    ])
    expect(cards.map((c) => c.id)).toContain('fresh')
    expect(cards.map((c) => c.id)).not.toContain('old')
  })

  it('knows which stage a drop means', () => {
    expect(stageAt(columnX(0), 0)).toBe('todo')
    expect(stageAt(columnX(1), 0)).toBe('doing')
    expect(stageAt(columnX(2), 0)).toBe('review')
    expect(stageAt(columnX(3), 0)).toBe('done')
    expect(stageAt(0, BOARD.shelfY)).toBe('blocked')
    expect(stageAt(0, BOARD.trayLine - 0.3)).toBe('canceled')
    expect(stageAt(20, 0)).toBeNull()
  })
})
