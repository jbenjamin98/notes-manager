import { useCallback, useEffect, useState } from 'react'
import type { RelationGraph } from '@shared/contract'

type Graph = RelationGraph
type Edge = Graph['edges'][number]
export type Selection = { kind: 'node' | 'edge'; id: string } | null
const DAY = 86_400_000

/** Everything the constellation needs from the page: its data, the chosen date and what is selected. */
export interface ConstellationState {
  graph: Graph | null
  at: number | null
  setAt: (t: number | null) => void
  play: boolean
  setPlay: (p: boolean) => void
  selection: Selection
  setSelection: (s: Selection) => void
  busy: boolean
  find: () => Promise<void>
  decide: (
    e: Edge,
    d: {
      decision: 'confirm' | 'reject'
      kind?: string
      label?: string
      dir?: 'ab' | 'ba' | 'both'
    }
  ) => Promise<void>
  from: number | null
  to: number
}

export function useConstellation(onFlash: (m: string) => void): ConstellationState {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [selection, setSelection] = useState<Selection>(null)
  const [at, setAt] = useState<number | null>(null) // null = today
  const [play, setPlay] = useState(false)
  const [busy, setBusy] = useState(false)
  const [to] = useState(() => Date.now())
  const load = useCallback(() => {
    void window.api.invoke('relations:graph').then((r) => r.ok && setGraph(r.data))
  }, [])
  useEffect(() => {
    load()
  }, [load])
  const from = graph?.from ? Date.parse(graph.from) : null
  useEffect(() => {
    if (!play || from === null) return
    const t = setInterval(() => {
      setAt((cur) => {
        const next = (cur ?? from) + Math.max(DAY, (to - from) / 120)
        if (next >= to) {
          setPlay(false)
          return null
        }
        return next
      })
    }, 80)
    return () => clearInterval(t)
  }, [play, from, to])
  const find = async (): Promise<void> => {
    setBusy(true)
    const r = await window.api.invoke('relations:analyze')
    setBusy(false)
    onFlash(r.ok ? r.data.message : 'Could not look for relationships.')
    load()
  }
  const decide: ConstellationState['decide'] = async (e, d) => {
    await window.api.invoke('relations:decide', { a: e.a, b: e.b, ...d })
    onFlash(
      d.decision === 'confirm' ? 'Saved. I will use this next time.' : 'Removed from the picture.'
    )
    setSelection(null)
    load()
  }
  return { graph, at, setAt, play, setPlay, selection, setSelection, busy, find, decide, from, to }
}
