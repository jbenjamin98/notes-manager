import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { Vector3 } from 'three'
import type { NoteSummary, TaskItem } from '@shared/contract'
import TaskDetail, { type TaskPatch } from '../components/TaskDetail'
import { ChatPanel, Nudge } from './ChatPanel'
import { useAgentChat } from './chat'
import { Effects, Flight, LoadingBar } from './common'
import { type Goal } from './helpers'
import { ConstellationPanel } from './Constellation'
import { useConstellation } from './constellationData'
import IslandScene, { type Views } from './IslandScene'
import ItemCard from './ItemCard'
import LibraryScene from './LibraryScene'
import MailboxPanel from './MailboxPanel'
import TimelineScene from './TimelineScene'
import { buildEvents, KINDS, KIND, type TimeEvent } from './timelineData'
import type { Quality, SceneId, WorldActions, WorldItem } from './types'

const DAY = 86_400_000
const QUALITY_KEY = 'nm.world.quality'

/** Can this computer draw WebGL at all? (Some remote desktops and old drivers cannot.) */
function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

function Unavailable({ onBack }: { onBack: () => void }): React.JSX.Element {
  return (
    <div
      className="grid h-full place-items-center p-6 text-center text-white"
      data-testid="world-unavailable"
    >
      <div className="max-w-sm text-sm">
        <p className="font-semibold">3D is not available on this computer</p>
        <p className="mt-1 text-xs text-white/60">
          Your graphics settings do not allow it. Nothing else is affected.
        </p>
        <button
          className="mt-3 rounded-full border border-white/30 px-3 py-1 text-xs font-semibold hover:bg-white/10"
          onClick={onBack}
        >
          Back to the app
        </button>
      </div>
    </div>
  )
}

/** A graphics failure inside the 3D world must never take the app down with it. */
class WorldBoundary extends Component<
  { children: ReactNode; onBack: () => void },
  { bad: boolean }
> {
  state = { bad: false }
  static getDerivedStateFromError(): { bad: boolean } {
    return { bad: true }
  }
  render(): ReactNode {
    return this.state.bad ? <Unavailable onBack={this.props.onBack} /> : this.props.children
  }
}

const chip =
  'rounded-full border border-white/25 bg-black/45 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur hover:bg-black/65'

/**
 * The 3D world, full window: the island (mailbox, quest board, the stars above), the library behind
 * the book on the podium, and the timeline under the aurora. Back always leaves one step.
 */
export default function WorldApp({
  notes,
  tasks,
  onUpdateTask,
  onOpenNote,
  onOpenEntity,
  onFlash,
  onBack
}: {
  notes: NoteSummary[]
  tasks: TaskItem[]
  onUpdateTask: (id: string, patch: TaskPatch) => void
  onOpenNote: (path: string) => void
  onOpenEntity: (id: string) => void
  onFlash: (m: string, undo?: () => void) => void
  onBack: () => void
}): React.JSX.Element {
  const [gl] = useState(webglAvailable)
  const [scene, setScene] = useState<SceneId>('island')
  const [quality, setQuality] = useState<Quality>(
    () => (localStorage.getItem(QUALITY_KEY) as Quality | null) ?? 'high'
  )
  const setQ = useCallback((q: Quality) => {
    setQuality(q)
    localStorage.setItem(QUALITY_KEY, q)
  }, [])

  // What the world shows from the Action Center: letters to read, and knowledge filed on its own.
  const [letters, setLetters] = useState<WorldItem[]>([])
  const [filed, setFiled] = useState<WorldItem[]>([])
  const load = useCallback(() => {
    void Promise.all([window.api.invoke('inbox:list'), window.api.invoke('inbox:filed')]).then(
      ([a, f]) => {
        const soon = Date.now() + 2 * DAY
        setLetters(
          (a.ok ? a.data : []).map((i) => ({
            id: i.id,
            kind: i.kind,
            text: i.text,
            sourceType: i.sourceType,
            sourceLabel: i.sourceLabel,
            due: i.due,
            owner: i.owner,
            at: i.sourceAt,
            urgent:
              (!!i.due && Date.parse(i.due) < soon) ||
              ((i.kind === 'ask' || i.kind === 'promise') && i.confidence >= 0.75)
          }))
        )
        setFiled(
          (f.ok ? f.data : []).map((i) => ({
            id: i.id,
            kind: i.kind as WorldItem['kind'],
            text: i.text,
            sourceType: i.sourceLabel.startsWith('Chat') ? 'chat' : 'email',
            sourceLabel: i.sourceLabel,
            due: null,
            owner: null,
            at: i.filedAt,
            urgent: false,
            filed: i.state
          }))
        )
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
      ask: async (text) => {
        const r = await window.api.invoke('assistant:send', { text })
        if (!r.ok) throw new Error('send failed')
        return [...r.data].reverse().find((m) => m.role === 'assistant')?.content ?? ''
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
      }
    }),
    [load, onFlash]
  )

  const chat = useAgentChat(actions.ask)
  const stars = useConstellation(onFlash)
  const goal = useRef<Goal | null>(null)
  const followRef = useRef<Vector3 | null>(null)
  const [views, setViews] = useState<Views>({})
  const [focus, setFocusState] = useState('island')
  const [follow, setFollow] = useState(false)
  const fly = (name: string): void => {
    const v = views[name]
    if (!v) return
    goal.current = { pos: v.pos.clone(), target: v.target.clone() }
    setFocusState(name)
  }
  const onViews = useCallback((v: Views) => setViews(v), [])

  const [mailbox, setMailbox] = useState<{
    tab: 'letters' | 'write'
    text: string
    open: string | null
  } | null>(null)
  const [openTask, setOpenTask] = useState<string | null>(null)
  const detail = tasks.find((t) => t.id === openTask) ?? null
  const [openItem, setOpenItem] = useState<string | null>(null)
  const item = [...letters, ...filed].find((i) => i.id === openItem) ?? null

  // Timeline
  const events = useMemo(
    () => buildEvents(notes, tasks, [...letters, ...filed]),
    [notes, tasks, letters, filed]
  )
  const [frac, setFrac] = useState(1)
  const [pickedEvent, setPickedEvent] = useState<TimeEvent | null>(null)
  const keys = useRef({ dir: 0, run: false })
  const [now] = useState(() => Date.now())
  const range = useMemo(() => {
    const start = Math.min(events[0]?.at ?? now, now - 60 * DAY)
    return { start, end: now }
  }, [events, now])
  const dateAt = new Date(range.start + frac * (range.end + 7 * DAY - range.start))

  const go = useCallback((s: SceneId) => {
    setScene(s)
    setMailbox(null)
    setOpenItem(null)
    setPickedEvent(null)
    followRef.current = null
    goal.current = null
    setFocusState('island')
    chat.setOpen(false)
    chat.setNudge(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const back = useCallback(() => {
    if (scene === 'island') onBack()
    else go('island')
  }, [scene, onBack, go])

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      if (e.key === 'Escape') {
        if (mailbox || openItem || openTask || chat.open || pickedEvent || stars.selection) {
          setMailbox(null)
          setOpenItem(null)
          setOpenTask(null)
          chat.setOpen(false)
          setPickedEvent(null)
          stars.setSelection(null)
        } else back()
      }
      if (scene === 'timeline') {
        if (e.key === 'ArrowRight') keys.current = { dir: 1, run: e.shiftKey }
        if (e.key === 'ArrowLeft') keys.current = { dir: -1, run: e.shiftKey }
      }
    }
    const up = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') keys.current = { dir: 0, run: false }
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [mailbox, openItem, openTask, chat, pickedEvent, stars, back, scene])

  if (!gl)
    return (
      <div className="fixed inset-0 z-[45] bg-[#05060f]">
        <Unavailable onBack={onBack} />
      </div>
    )
  const looking = scene === 'island' && focus === 'stars'
  return (
    <div
      className="fixed inset-0 z-[45] overflow-hidden bg-[#05060f]"
      data-testid="world-app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const t = e.dataTransfer.getData('text/plain').trim()
        if (!t || scene !== 'island') return
        e.preventDefault()
        setMailbox({ tab: 'write', text: t.slice(0, 2000), open: null })
      }}
    >
      <WorldBoundary onBack={onBack}>
        <Canvas
          dpr={quality === 'high' ? [1, 1.75] : 1}
          camera={{ position: [0, 12, 27], fov: 45, far: 400 }}
          gl={{ antialias: quality === 'high', powerPreference: 'high-performance' }}
          onPointerMissed={() => {
            stars.setSelection(null)
          }}
        >
          <OrbitControls makeDefault enableDamping enablePan={false} />
          <Flight goal={goal} />
          <Suspense fallback={null}>
            {scene === 'island' ? (
              <IslandScene
                letters={letters}
                tasks={tasks}
                chat={chat}
                stars={stars}
                goal={goal}
                focus={focus}
                setFocus={setFocusState}
                onViews={onViews}
                onScene={go}
                onOpenLetter={(id) => {
                  setMailbox({ tab: 'letters', text: '', open: id })
                }}
                onOpenMailbox={() =>
                  setMailbox({ tab: letters.length ? 'letters' : 'write', text: '', open: null })
                }
                onOpenTask={setOpenTask}
                onMoveTask={(id, stage) => onUpdateTask(id, { stage })}
                follow={follow}
                followRef={followRef}
              />
            ) : scene === 'library' ? (
              <LibraryScene
                notes={notes}
                items={[
                  ...filed,
                  ...letters.filter((l) => !['ask', 'promise', 'action'].includes(l.kind))
                ]}
                chat={chat}
                onScene={go}
                onOpenNote={(p) => {
                  onOpenNote(p)
                  onBack()
                }}
                onOpenItem={setOpenItem}
              />
            ) : (
              <TimelineScene
                events={events}
                frac={frac}
                onFrac={setFrac}
                picked={pickedEvent?.id ?? null}
                onPick={setPickedEvent}
                keys={keys}
              />
            )}
          </Suspense>
          <Effects quality={quality} onQuality={setQ} />
        </Canvas>
        <LoadingBar />

        {/* top bar */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          <button className={`${chip} pointer-events-auto`} data-testid="world-back" onClick={back}>
            ← {scene === 'island' ? 'Back to the app' : 'Back to the island'}
          </button>
          {scene === 'island' && (
            <div
              className="pointer-events-auto flex flex-wrap justify-center gap-1.5"
              role="group"
              aria-label="Where to look"
            >
              {(
                [
                  ['island', 'Island'],
                  ['board', 'Quest board'],
                  ['mailbox', 'Mailbox'],
                  ['stars', 'Relationships']
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={focus === id}
                  data-testid={`world-look-${id}`}
                  className={`${chip} ${focus === id ? 'bg-sky-500/70' : ''}`}
                  onClick={() => fly(id)}
                >
                  {label}
                </button>
              ))}
              {(
                [
                  ['library', 'Library'],
                  ['timeline', 'Timeline']
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  data-testid={`world-go-${id}`}
                  className={chip}
                  onClick={() => go(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {scene !== 'timeline' ? (
            <div className="pointer-events-auto flex gap-1.5">
              {scene === 'island' && (
                <button
                  aria-pressed={follow}
                  className={`${chip} ${follow ? 'bg-sky-500/70' : ''}`}
                  onClick={() => setFollow((f) => !f)}
                >
                  Follow
                </button>
              )}
              <button className={chip} onClick={() => chat.setOpen(true)}>
                Talk
              </button>
              <button
                className={chip}
                title="Lower quality runs smoother on slow computers"
                onClick={() => setQ(quality === 'high' ? 'low' : 'high')}
              >
                {quality === 'high' ? 'High quality' : 'Light mode'}
              </button>
            </div>
          ) : (
            <span />
          )}
        </div>

        {/* what each scene needs on the page */}
        {scene === 'island' && (
          <ConstellationPanel
            state={stars}
            onOpenEntity={(id) => {
              onOpenEntity(id)
              onBack()
            }}
            showControls={looking}
          />
        )}
        {scene === 'timeline' && (
          <>
            <div className="absolute inset-x-0 bottom-4 mx-auto w-[min(40rem,calc(100%-2rem))] rounded-2xl border border-white/20 bg-black/60 px-4 py-2 text-xs text-white backdrop-blur">
              <div className="flex items-center gap-3">
                <span className="w-28 font-semibold tabular-nums">
                  {dateAt.toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric'
                  })}
                </span>
                <input
                  aria-label="Time"
                  data-testid="timeline-slider"
                  type="range"
                  min={0}
                  max={1000}
                  value={Math.round(frac * 1000)}
                  onChange={(e) => setFrac(Number(e.target.value) / 1000)}
                  className="min-w-0 flex-1"
                />
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/70">
                <span>← → to walk, Shift to run. Drag far and the avatar runs.</span>
                <span className="flex gap-3">
                  {KINDS.map((k) => (
                    <span key={k} className="flex items-center gap-1">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: KIND[k].color }}
                      />
                      {KIND[k].name}
                    </span>
                  ))}
                </span>
              </div>
            </div>
            {pickedEvent && (
              <aside className="absolute top-16 right-4 w-72 rounded-2xl border border-white/20 bg-black/75 p-3 text-xs text-white backdrop-blur">
                <div className="mb-1 flex items-center gap-2">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: KIND[pickedEvent.kind].color }}
                  />
                  <span className="font-semibold">{KIND[pickedEvent.kind].name}</span>
                  <span className="text-white/50">
                    {new Date(pickedEvent.at).toLocaleDateString()}
                  </span>
                  <button
                    aria-label="Close"
                    className="ml-auto text-white/60 hover:text-white"
                    onClick={() => setPickedEvent(null)}
                  >
                    ✕
                  </button>
                </div>
                <p className="text-[13px] leading-snug">{pickedEvent.label}</p>
                {(pickedEvent.kind === 'note' || pickedEvent.kind === 'meeting') && (
                  <button
                    className={`${chip} mt-2`}
                    onClick={() => {
                      onOpenNote(pickedEvent.ref)
                      onBack()
                    }}
                  >
                    Open the note
                  </button>
                )}
                {(pickedEvent.kind === 'task' || pickedEvent.kind === 'done') && (
                  <button className={`${chip} mt-2`} onClick={() => setOpenTask(pickedEvent.ref)}>
                    Open the task
                  </button>
                )}
              </aside>
            )}
          </>
        )}

        {mailbox && scene === 'island' && (
          <MailboxPanel
            key={`${mailbox.tab}|${mailbox.open ?? ''}|${mailbox.text}`}
            letters={letters}
            actions={actions}
            startOn={mailbox.tab}
            initialText={mailbox.text}
            openId={mailbox.open}
            onClose={() => setMailbox(null)}
          />
        )}
        {item && scene === 'library' && (
          <ItemCard
            item={item}
            actions={actions}
            onDone={() => setOpenItem(null)}
            className="absolute top-16 right-4 w-72 rounded-2xl border border-white/20 bg-black/80 p-3 text-xs text-white shadow-xl backdrop-blur"
          />
        )}
        {chat.open && <ChatPanel chat={chat} />}
        {chat.nudge && !chat.open && (
          <Nudge
            text={chat.nudge}
            onTalk={() => chat.setOpen(true)}
            onClose={() => chat.setNudge(null)}
          />
        )}
        {detail && (
          <TaskDetail
            task={detail}
            onClose={() => setOpenTask(null)}
            onUpdate={onUpdateTask}
            onOpenNote={(p) => {
              onOpenNote(p)
              onBack()
            }}
            onFlash={onFlash}
          />
        )}
      </WorldBoundary>
    </div>
  )
}
