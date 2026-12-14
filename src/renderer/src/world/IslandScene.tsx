import { useEffect, useMemo, useRef, useState } from 'react'
import { useGLTF } from '@react-three/drei'
import { Vector3 } from 'three'
import type { TaskItem } from '@shared/contract'
import Agent, { type Spot } from './Agent'
import { MODELS } from './assets'
import type { Stage } from './boardLayout'
import type { AgentChat } from './chat'
import { CameraStart, Island, Prop } from './common'
import { goalOf, seeded, type Goal } from './helpers'
import { ConstellationField } from './Constellation'
import type { ConstellationState } from './constellationData'
import type { Ground } from './ground'
import { Aurora, Letters, Podium, TimelineDiorama } from './props'
import QuestBoard, { BOARD_LIFT } from './QuestBoard'
import type { SceneId, WorldItem } from './types'

const BOARD_SCALE = 0.24
const STARS_Y = 17

/** Named camera spots the page offers as buttons. */
export type Views = Record<string, Goal>

/** The island: the mailbox, the quest board, the book on its podium, and the stars above. */
export default function IslandScene({
  letters,
  tasks,
  chat,
  stars,
  goal,
  focus,
  setFocus,
  onViews,
  onScene,
  onOpenLetter,
  onOpenMailbox,
  onOpenTask,
  onMoveTask,
  follow,
  followRef
}: {
  letters: WorldItem[]
  tasks: TaskItem[]
  chat: AgentChat
  stars: ConstellationState
  goal: React.RefObject<Goal | null>
  focus: string
  setFocus: (f: string) => void
  onViews: (v: Views) => void
  onScene: (s: SceneId) => void
  onOpenLetter: (id: string) => void
  onOpenMailbox: () => void
  onOpenTask: (id: string) => void
  onMoveTask: (id: string, stage: Stage) => void
  follow: boolean
  followRef: React.RefObject<Vector3 | null>
}): React.JSX.Element {
  const [ground, setGround] = useState<Ground | null>(null)

  const layout = useMemo(() => {
    if (!ground) return null
    const at = (fx: number, fz: number, s: string): [number, number] =>
      ground.near(fx, fz, 0.03, seeded(s))
    const mail = at(-0.55, 0.3, 'mail')
    const tree = at(0.6, 0.0, 'tree')
    const board = at(0.05, -0.3, 'board')
    const podium = at(-0.55, -0.4, 'podium')
    const dio = at(0.5, 0.5, 'dio')
    const turn = Math.atan2(-board[0], -board[1])
    return { mail, tree, board, podium, dio, turn }
  }, [ground])

  // Where the camera can go: the buttons on the page read this.
  const views = useMemo<Views | null>(() => {
    if (!ground || !layout) return null
    const bx = layout.board[0]
    const bz = layout.board[1]
    const by = ground.y(bx, bz) + BOARD_LIFT * BOARD_SCALE
    const out = new Vector3(Math.sin(layout.turn), 0, Math.cos(layout.turn))
    const [mx, mz] = layout.mail
    const my = ground.y(mx, mz)
    return {
      island: goalOf([0, 10, 22], [0, 7, 0]),
      board: {
        pos: new Vector3(bx, by + 0.45, bz).addScaledVector(out, 4.3),
        target: new Vector3(bx, by, bz)
      },
      mailbox: goalOf([mx + 3.2, my + 2.6, mz + 5.2], [mx, my + 1.2, mz]),
      stars: goalOf([0, STARS_Y + 2, 27], [0, STARS_Y, 0])
    }
  }, [ground, layout])
  useEffect(() => {
    if (views) onViews(views)
  }, [views, onViews])

  const overdue = tasks.filter(
    (t) => t.status === 'open' && t.due && t.due < new Date().toISOString().slice(0, 10)
  ).length
  const spots: Spot[] = useMemo(
    () =>
      layout
        ? [
            { x: layout.mail[0], z: layout.mail[1], poi: 'mailbox' },
            { x: layout.board[0], z: layout.board[1], poi: 'board' },
            { x: layout.podium[0], z: layout.podium[1], poi: 'podium' },
            { x: layout.tree[0], z: layout.tree[1], poi: 'tree' }
          ]
        : [],
    [layout]
  )
  const lastNudge = useRef(0)
  const arrive = (s: Spot): void => {
    if (chat.open || Date.now() - lastNudge.current < 90_000) return
    let text: string | null = null
    if (s.poi === 'mailbox' && letters.length)
      text = `${letters.length === 1 ? 'One letter is' : `${letters.length} letters are`} waiting in the mailbox.`
    else if (s.poi === 'board' && overdue)
      text = `${overdue === 1 ? 'One quest is' : `${overdue} quests are`} overdue on the board.`
    if (text) {
      lastNudge.current = Date.now()
      chat.setNudge(text)
    }
  }

  const gy = (p: [number, number]): number => (ground ? ground.y(p[0], p[1]) : 0)
  return (
    <>
      <CameraStart pos={[0, 10, 22]} target={[0, 7, 0]} min={3} max={70} maxPolar={Math.PI / 1.9} />
      <color attach="background" args={['#04050d']} />
      <fog attach="fog" args={['#04050d', 60, 150]} />
      <ambientLight intensity={0.55} color="#8aa0ff" />
      <directionalLight position={[8, 14, 9]} intensity={1.3} color="#d6dcff" />
      <Aurora position={[0, 24, -70]} onClick={() => onScene('timeline')} />
      <ConstellationField state={stars} position={[0, STARS_Y, 0]} scale={1.35} />
      <Island onGround={setGround} />
      {ground && layout && (
        <>
          <Prop
            url={MODELS.mailbox}
            size={2.1}
            at={layout.mail}
            y={gy(layout.mail)}
            label="Mailbox · letters & notes"
            onClick={() => {
              setFocus('mailbox')
              onOpenMailbox()
            }}
          />
          <Letters
            items={letters}
            center={[layout.mail[0], gy(layout.mail), layout.mail[1]]}
            onOpen={onOpenLetter}
          />
          <Prop url={MODELS.tree} size={5.5} at={layout.tree} y={gy(layout.tree)} />
          <QuestBoard
            tasks={tasks}
            position={[layout.board[0], gy(layout.board), layout.board[1]]}
            turn={layout.turn}
            scale={BOARD_SCALE}
            focused={focus === 'board'}
            onFocus={() => {
              setFocus('board')
              if (views)
                goal.current = { pos: views.board.pos.clone(), target: views.board.target.clone() }
            }}
            onMove={onMoveTask}
            onOpen={onOpenTask}
          />
          <Podium
            position={[layout.podium[0], gy(layout.podium), layout.podium[1]]}
            onClick={() => onScene('library')}
          />
          <TimelineDiorama
            position={[layout.dio[0], gy(layout.dio), layout.dio[1]]}
            onClick={() => onScene('timeline')}
          />
          <Agent
            ground={ground}
            spots={spots}
            home={ground.near(0, 0.2, 0.1, Math.random)}
            chat={chat}
            onArrive={arrive}
            follow={follow}
            followRef={followRef}
          />
        </>
      )}
    </>
  )
}

useGLTF.preload(MODELS.island, false)
