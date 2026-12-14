import { lazy, Suspense, useState } from 'react'
import { useNavState } from '../nav'
import ActionCenter from './ActionCenter'
import ChatView from './ChatView'
import EmailView from './EmailView'
import FactsPage from './FactsPage'
import type { GmailOverview, GmailStatus, TaskItem } from '@shared/contract'
import type { TaskPatch } from './TaskDetail'

// The 3D world (three.js) is a separate chunk: nothing of it loads until you switch to it.
const WorldPage = lazy(() => import('../world/WorldPage'))

const VIEW_KEY = 'nm.actions.view'

export type ActionsSection = 'act' | 'facts' | 'mail' | 'chat'

const SECTIONS: { id: ActionsSection; label: string; hint: string }[] = [
  { id: 'act', label: 'Needs action', hint: 'Mail, chat and meeting follow-ups that want you.' },
  {
    id: 'facts',
    label: 'Decisions & facts',
    hint: 'Things worth knowing. Email and chat ones are filed for you.'
  },
  {
    id: 'mail',
    label: 'Email',
    hint: 'Every email thread that wants a reply, starred or labelled for follow-up.'
  },
  { id: 'chat', label: 'Chat', hint: 'Google Chat conversations ranked by how much they need you.' }
]

/**
 * The one place for everything found in your mail, chat and meetings: what needs you (ranked, with
 * the unimportant held back under Hidden) and the decisions and facts worth keeping. The fuller
 * mail and chat pages are one click away from the header.
 */
export default function ActionsPage({
  onFlash,
  onSettings,
  mail,
  gmail,
  onConnect,
  onSync,
  tasks,
  onUpdateTask,
  onOpenNote,
  onOpenEntity
}: {
  onFlash: (m: string, undo?: () => void) => void
  onSettings: () => void
  mail: GmailOverview | null
  gmail: GmailStatus
  onConnect: () => void
  onSync: () => void
  tasks: TaskItem[]
  onUpdateTask: (id: string, patch: TaskPatch) => void
  onOpenNote: (path: string) => void
  onOpenEntity: (id: string) => void
}): React.JSX.Element {
  const [section, setSection] = useNavState<ActionsSection>('actions.section', 'act')
  const [view, setViewState] = useState<'list' | '3d'>(() =>
    localStorage.getItem(VIEW_KEY) === '3d' ? '3d' : 'list'
  )
  const setView = (v: 'list' | '3d'): void => {
    setViewState(v)
    localStorage.setItem(VIEW_KEY, v)
  }
  return (
    <div className="flex h-full flex-col px-6 pt-5" data-testid="actions-page">
      <header className="mx-auto mb-3 w-full max-w-3xl">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Action Center</h1>
          <div
            role="group"
            aria-label="View"
            className="ml-auto inline-grid grid-cols-2 gap-0.5 rounded-full border border-line bg-field/70 p-0.5 text-xs font-semibold"
          >
            {(['list', '3d'] as const).map((v) => (
              <button
                key={v}
                aria-pressed={view === v}
                data-testid={`ac-view-${v}`}
                onClick={() => setView(v)}
                className={`rounded-full px-3 py-0.5 ${view === v ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg'}`}
              >
                {v === 'list' ? 'List' : '3D'}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1 text-xs text-muted">
          Email, chat and meeting follow-ups that need you, most important first. Mark what matters
          and it learns.
        </p>
        <div
          role="group"
          aria-label="Action Center sections"
          hidden={view === '3d'}
          className="mt-3 inline-grid grid-cols-4 gap-1 rounded-full border border-line bg-field/70 p-0.5 text-xs font-semibold"
        >
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              aria-pressed={section === s.id}
              title={s.hint}
              data-testid={`ac-section-${s.id}`}
              onClick={() => setSection(s.id)}
              className={`rounded-full px-3 py-1 ${section === s.id ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </header>
      <div
        className={`mx-auto min-h-0 w-full flex-1 ${view === '3d' ? 'max-w-5xl pb-4' : 'max-w-3xl'}`}
      >
        {view === '3d' ? (
          <Suspense
            fallback={<p className="px-2 py-6 text-center text-sm text-muted">Loading 3D…</p>}
          >
            <WorldPage
              onFlash={onFlash}
              onList={() => setView('list')}
              tasks={tasks}
              onUpdateTask={onUpdateTask}
              onOpenNote={onOpenNote}
              onOpenEntity={onOpenEntity}
            />
          </Suspense>
        ) : section === 'act' ? (
          <ActionCenter onFlash={onFlash} onSettings={onSettings} />
        ) : section === 'facts' ? (
          <FactsPage embedded onFlash={onFlash} />
        ) : section === 'mail' ? (
          <div className="h-full overflow-y-auto pb-6" data-testid="mail-section">
            <EmailView
              embedded
              mail={mail}
              gmail={gmail}
              onConnect={onConnect}
              onSync={onSync}
              onSettings={onSettings}
              onFlash={onFlash}
            />
          </div>
        ) : (
          <div className="h-full overflow-y-auto pb-6" data-testid="chat-section">
            <ChatView embedded onSettings={onSettings} />
          </div>
        )}
      </div>
    </div>
  )
}
