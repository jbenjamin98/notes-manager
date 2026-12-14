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

/** A task as an illustrated quest poster: parchment, an emblem for how big the quest is, the wording and the reward date. */
export function posterTexture(t: TaskItem, today: string): CanvasTexture {
  const w = 512
  const h = 132
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  // Parchment with a torn edge.
  const rough = (i: number): number => ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 4
  g.beginPath()
  g.moveTo(4, 4)
  for (let x = 4; x <= w - 4; x += 16) g.lineTo(x, 3 + Math.abs(rough(x)))
  for (let y = 4; y <= h - 4; y += 16) g.lineTo(w - 3 - Math.abs(rough(y + 100)), y)
  for (let x = w - 4; x >= 4; x -= 16) g.lineTo(x, h - 3 - Math.abs(rough(x + 200)))
  for (let y = h - 4; y >= 4; y -= 16) g.lineTo(3 + Math.abs(rough(y + 300)), y)
  g.closePath()
  const grad = g.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#f0dfb0')
  grad.addColorStop(1, '#d9c08a')
  g.fillStyle = grad
  g.fill()
  g.lineWidth = 2
  g.strokeStyle = 'rgba(90, 60, 20, 0.55)'
  g.stroke()
  // Emblem: skull-and-swords for big quests, a shield for middling ones, a scroll for small ones.
  const ink = '#4a3015'
  g.strokeStyle = ink
  g.fillStyle = ink
  g.lineWidth = 4
  g.lineCap = 'round'
  const ex = 52
  const ey = 62
  if (t.priority === 'High') {
    g.beginPath()
    g.moveTo(ex - 26, ey - 26)
    g.lineTo(ex + 26, ey + 26)
    g.moveTo(ex + 26, ey - 26)
    g.lineTo(ex - 26, ey + 26)
    g.stroke()
    g.fillStyle = '#e8d5a0'
    g.beginPath()
    g.arc(ex, ey - 3, 15, 0, Math.PI * 2)
    g.fill()
    g.stroke()
    g.fillStyle = ink
    g.fillRect(ex - 8, ey - 7, 5, 6)
    g.fillRect(ex + 3, ey - 7, 5, 6)
  } else if (t.priority === 'Medium') {
    g.beginPath()
    g.moveTo(ex - 20, ey - 24)
    g.lineTo(ex + 20, ey - 24)
    g.lineTo(ex + 20, ey + 4)
    g.quadraticCurveTo(ex + 18, ey + 24, ex, ey + 30)
    g.quadraticCurveTo(ex - 18, ey + 24, ex - 20, ey + 4)
    g.closePath()
    g.stroke()
    g.beginPath()
    g.moveTo(ex, ey - 24)
    g.lineTo(ex, ey + 30)
    g.moveTo(ex - 20, ey - 6)
    g.lineTo(ex + 20, ey - 6)
    g.stroke()
  } else {
    g.strokeRect(ex - 22, ey - 22, 44, 44)
    g.lineWidth = 3
    for (let i = 0; i < 4; i++) {
      g.beginPath()
      g.moveTo(ex - 14, ey - 12 + i * 9)
      g.lineTo(ex + 14, ey - 12 + i * 9)
      g.stroke()
    }
  }
  g.fillStyle = '#3b2610'
  g.font = '700 26px Georgia, "Times New Roman", serif'
  wrap(g, t.description, 100, 14, w - 130, 2, 30)
  const overdue = t.status === 'open' && t.due !== null && t.due < today
  g.font = 'italic 600 21px Georgia, serif'
  g.fillStyle = overdue ? '#9b1c1c' : '#6b4a1e'
  const bits = [
    t.due ? `${overdue ? 'OVERDUE' : 'Reward by'} ${t.due.slice(5)}` : 'No deadline',
    t.people?.length ? `for ${t.people[0]}` : ''
  ].filter(Boolean)
  g.fillText(bits.join('  ·  '), 100, h - 18)
  if (t.stage === 'blocked' || t.status === 'canceled') {
    g.fillStyle = '#a32020'
    g.beginPath()
    g.arc(w - 30, h - 32, 14, 0, Math.PI * 2)
    g.fill()
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
