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

const shortDate = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** A task as a card on the quest board: priority stripe, the wording, due date and who it is for. */
export function posterTexture(t: TaskItem, today: string): CanvasTexture {
  const w = 646
  const h = 256
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const sans = 'Inter, "Segoe UI", system-ui, sans-serif'
  const stripe = PRIORITY[t.priority ?? ''] ?? '#5b8cff'
  const overdue = t.status === 'open' && t.due !== null && t.due < today
  // Paper kept below the bloom threshold, so the wording stays crisp.
  g.beginPath()
  g.roundRect(4, 4, w - 8, h - 8, 26)
  g.fillStyle = '#ded6c2'
  g.fill()
  g.save()
  g.clip()
  g.fillStyle = stripe
  g.fillRect(0, 0, 24, h)
  g.restore()
  if (t.stage === 'blocked') {
    g.lineWidth = 8
    g.strokeStyle = '#a32d2d'
    g.stroke()
  }
  g.fillStyle = '#231a0e'
  g.font = `600 44px ${sans}`
  wrap(g, t.description, 52, 30, w - 84, 2, 54)
  g.font = `600 32px ${sans}`
  const due = t.due ? `${overdue ? 'Overdue · ' : 'Due '}${shortDate(t.due)}` : 'No date'
  const pill = g.measureText(due).width + 36
  g.beginPath()
  g.roundRect(48, h - 74, pill, 50, 25)
  g.fillStyle = overdue ? '#a32d2d' : 'rgba(35, 26, 14, 0.12)'
  g.fill()
  g.fillStyle = overdue ? '#f6e9e0' : '#4d3f28'
  g.textBaseline = 'middle'
  g.fillText(due, 66, h - 48)
  const who = t.people?.[0]
  if (who) {
    g.textAlign = 'right'
    g.fillStyle = '#4d3f28'
    let name = who
    while (g.measureText(name).width > w - pill - 120 && name.length > 2) name = name.slice(0, -2)
    g.fillText(name === who ? name : name + '…', w - 32, h - 48)
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** A rounded area of the board: a column, the blocked strip or the closed tray. */
export function zoneTexture(
  width: number,
  height: number,
  fill: string,
  stroke: string,
  dashed = false
): CanvasTexture {
  const px = 100
  const c = document.createElement('canvas')
  c.width = Math.round(width * px)
  c.height = Math.round(height * px)
  const g = c.getContext('2d')!
  g.beginPath()
  g.roundRect(3, 3, c.width - 6, c.height - 6, 18)
  g.fillStyle = fill
  g.fill()
  g.lineWidth = 3
  g.strokeStyle = stroke
  if (dashed) g.setLineDash([14, 10])
  g.stroke()
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}
