import { CanvasTexture, SRGBColorSpace } from 'three'
import type { TaskItem } from '@shared/contract'

const PRIORITY: Record<string, string> = { High: '#ff6b6b', Medium: '#ffb347', Low: '#7c8bb0' }

/** Draws a task as a glass card on a 2D canvas: priority bar, wording, due date, comment count. */
export function cardTexture(t: TaskItem, today: string): CanvasTexture {
  const w = 512
  const h = 132
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const bar = PRIORITY[t.priority ?? ''] ?? '#5b8cff'
  const round = (x: number, y: number, ww: number, hh: number, r: number): void => {
    g.beginPath()
    g.roundRect(x, y, ww, hh, r)
  }
  round(3, 3, w - 6, h - 6, 22)
  g.fillStyle = 'rgba(16, 22, 48, 0.88)'
  g.fill()
  g.lineWidth = 3
  g.strokeStyle = 'rgba(160, 180, 255, 0.55)'
  g.stroke()
  round(3, 3, 16, h - 6, 8)
  g.fillStyle = bar
  g.fill()
  g.fillStyle = '#f3f6ff'
  g.font = '600 27px Inter, system-ui, sans-serif'
  wrap(g, t.description, 40, 16, w - 70, 2, 31)
  const overdue = t.status === 'open' && t.due !== null && t.due < today
  g.font = '500 23px Inter, system-ui, sans-serif'
  g.fillStyle = overdue ? '#ff8a8a' : '#9fb0e0'
  const bits = [
    t.due ? `${overdue ? 'Overdue ' : 'Due '}${t.due.slice(5)}` : '',
    t.people?.length ? `with ${t.people[0]}` : '',
    t.comments ? `💬 ${t.comments}` : ''
  ].filter(Boolean)
  g.fillText(bits.join('  ·  '), 40, h - 18)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** A small label ("+4 more", a column title) on a transparent canvas. */
export function labelTexture(text: string, size = 44, color = '#dfe6ff'): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 96
  const g = c.getContext('2d')!
  g.font = `700 ${size}px Inter, system-ui, sans-serif`
  g.fillStyle = color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 256, 50)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}

function wrap(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  maxLines: number,
  lh: number
): void {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word
    if (g.measureText(next).width > maxW && cur) {
      lines.push(cur)
      cur = word
    } else cur = next
  }
  if (cur) lines.push(cur)
  const shown = lines.slice(0, maxLines)
  if (lines.length > maxLines) {
    let last = shown[maxLines - 1]
    while (g.measureText(last + '…').width > maxW && last.length > 1) last = last.slice(0, -1)
    shown[maxLines - 1] = last + '…'
  }
  shown.forEach((l, i) => g.fillText(l, x, y + i * lh + 24))
}
