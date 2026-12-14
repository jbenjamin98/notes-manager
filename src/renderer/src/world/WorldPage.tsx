import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { TaskItem } from '@shared/contract'
import TaskDetail, { type TaskPatch } from '../components/TaskDetail'
import Constellation from './Constellation'
import TasksWorld from './TasksWorld'
import WorldView from './WorldView'
import type { WorldActions, WorldItem } from './types'

const DAY = 86_400_000
const SCENE_KEY = 'nm.world.scene'

/** Can this computer draw WebGL at all? (Some remote desktops and old drivers cannot.) */
function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

function Unavailable({ onList }: { onList?: () => void }): React.JSX.Element {
  return (
    <div
      className="grid h-full min-h-[240px] place-items-center rounded-2xl border border-line bg-surface p-6 text-center"
      data-testid="world-unavailable"
    >
      <div className="max-w-sm text-sm">
        <p className="font-semibold">3D is not available on this computer</p>
        <p className="mt-1 text-xs text-muted">
          Your graphics settings do not allow it, so the list view is used instead. Nothing else is
          affected.
        </p>
        {onList && (
          <button
            className="mt-3 rounded-full border border-line px-3 py-1 text-xs font-semibold hover:bg-hover"
            onClick={onList}
          >
            Back to the list
          </button>
        )}
      </div>
    </div>
  )
}

/** A graphics failure inside the 3D view must never take the app down with it. */
class WorldBoundary extends Component<
  { children: ReactNode; onList?: () => void },
  { bad: boolean }
> {
  state = { bad: false }
  static getDerivedStateFromError(): { bad: boolean } {
    return { bad: true }
  }
  render(): ReactNode {
    return this.state.bad ? <Unavailable onList={this.props.onList} /> : this.props.children
  }
}

/** Loads what the world shows (review items and what was filed on its own) and wires the actions. */
export default function WorldPage({
  onFlash,
  onList,
  tasks,
  onUpdateTask,
  onOpenNote,
  onOpenEntity
}: {
  onFlash: (m: string, undo?: () => void) => void
  onList?: () => void
  tasks: TaskItem[]
  onUpdateTask: (id: string, patch: TaskPatch) => void
  onOpenNote: (path: string) => void
  onOpenEntity: (id: string) => void
}): React.JSX.Element {
  const [gl] = useState(webglAvailable)
  type Scene = 'insights' | 'tasks' | 'relations'
  const [scene, setSceneState] = useState<Scene>(() => {
    const v = localStorage.getItem(SCENE_KEY)
    return v === 'tasks' || v === 'relations' ? v : 'insights'
  })
  const setScene = (s: Scene): void => {
    setSceneState(s)
    localStorage.setItem(SCENE_KEY, s)
  }
  const [openTask, setOpenTask] = useState<string | null>(null)
  const detail = tasks.find((t) => t.id === openTask) ?? null
  const [items, setItems] = useState<WorldItem[]>([])
  const load = useCallback(() => {
    void Promise.all([window.api.invoke('inbox:list'), window.api.invoke('inbox:filed')]).then(
      ([a, f]) => {
        const soon = Date.now() + 2 * DAY
        const review: WorldItem[] = (a.ok ? a.data : []).map((i) => ({
          id: i.id,
          kind: i.kind,
          text: i.text,
          sourceType: i.sourceType,
          sourceLabel: i.sourceLabel,
          due: i.due,
          owner: i.owner,
          urgent:
            (!!i.due && Date.parse(i.due) < soon) ||
            ((i.kind === 'ask' || i.kind === 'promise') && i.confidence >= 0.75)
        }))
        const filed: WorldItem[] = (f.ok ? f.data : []).map((i) => ({
          id: i.id,
          kind: i.kind as WorldItem['kind'],
          text: i.text,
          sourceType: i.sourceLabel.startsWith('Chat') ? 'chat' : 'email',
          sourceLabel: i.sourceLabel,
          due: null,
          owner: null,
          urgent: false,
          filed: i.state
        }))
        setItems([...review, ...filed])
      }
    )
  }, [])
  useEffect(() => {
    load()
    return window.api.on('assistant:changed', load)
  }, [load])

  const actions = useMemo<WorldActions>(
    () => ({
      accept: async (id) => {
        const r = await window.api.invoke('inbox:accept', { id })
        onFlash(r.ok ? 'Saved.' : 'Could not save that.')
        load()
      },
      dismiss: async (id) => {
        await window.api.invoke('inbox:dismiss', { id })
        load()
      },
      openSource: async (id) => {
        await window.api.invoke('inbox:open-source', { id })
      },
      filedReviewed: async (id) => {
        await window.api.invoke('inbox:filed-reviewed', { id })
        load()
      },
      filedUndo: async (id) => {
        await window.api.invoke('inbox:filed-undo', { id })
        onFlash('Taken out of the note.')
        load()
      },
      capture: async (text, as) => {
        if (as === 'task') {
          const r = await window.api.invoke('tasks:quick-add', { text: text.slice(0, 500) })
          if (!r.ok) throw new Error('save failed')
          return r.data.kind === 'waiting' ? 'Added to Waiting On.' : 'Added as a task.'
        }
        const r = await window.api.invoke('notes:quick-note', { text })
        if (!r.ok) throw new Error('save failed')
        return 'Saved as a note.'
      },
      ask: async (text) => {
        const r = await window.api.invoke('assistant:send', { text })
        if (!r.ok) throw new Error('send failed')
        return [...r.data].reverse().find((m) => m.role === 'assistant')?.content ?? ''
      }
    }),
    [load, onFlash]
  )

  if (!gl) return <Unavailable onList={onList} />
  return (
    <div className="relative h-full" data-testid="world-page">
      <WorldBoundary key={scene} onList={onList}>
        {scene === 'insights' ? (
          <WorldView items={items} actions={actions} />
        ) : scene === 'relations' ? (
          <Constellation onOpenEntity={onOpenEntity} onFlash={onFlash} />
        ) : (
          <TasksWorld
            tasks={tasks}
            onOpen={setOpenTask}
            onMove={(id, stage) => onUpdateTask(id, { stage })}
          />
        )}
      </WorldBoundary>
      <div
        role="group"
        aria-label="3D scene"
        className="absolute inset-x-0 top-3 mx-auto flex w-fit gap-0.5 rounded-full border border-white/25 bg-black/50 p-0.5 text-xs font-semibold text-white/80 backdrop-blur"
      >
        {(
          [
            ['insights', 'Insights'],
            ['tasks', 'Tasks'],
            ['relations', 'Relationships']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={scene === id}
            data-testid={`world-scene-${id}`}
            onClick={() => setScene(id)}
            className={`rounded-full px-3 py-1 ${scene === id ? 'bg-sky-500/70 text-white' : 'hover:text-white'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {detail && (
        <TaskDetail
          task={detail}
          onClose={() => setOpenTask(null)}
          onUpdate={onUpdateTask}
          onOpenNote={onOpenNote}
          onFlash={onFlash}
        />
      )}
    </div>
  )
}
