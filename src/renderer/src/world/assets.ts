// The models are bundled as data URLs (no file or network fetch, which the app's CSP and file://
// pages do not allow). Each is meshopt-compressed with WebP textures: see scripts/optimize-3d.mjs.
import avatar from '../assets/3d/avatar.glb?inline'
import island from '../assets/3d/island.glb?inline'
import mailbox from '../assets/3d/mailbox.glb?inline'
import tree from '../assets/3d/tree.glb?inline'
import moves from '../assets/3d/moves.glb?inline'
import quest_board from '../assets/3d/quest-board.glb?inline'
import podium from '../assets/3d/podium.glb?inline'
import book_open from '../assets/3d/book-open.glb?inline'
import book from '../assets/3d/book.glb?inline'
import bookshelf from '../assets/3d/bookshelf.glb?inline'
import star_3 from '../assets/3d/star-3.glb?inline'
import star_4 from '../assets/3d/star-4.glb?inline'
import star_5 from '../assets/3d/star-5.glb?inline'
import star_6 from '../assets/3d/star-6.glb?inline'
import star_8 from '../assets/3d/star-8.glb?inline'
import orb from '../assets/3d/orb.glb?inline'
import tl_note from '../assets/3d/tl-note.glb?inline'
import tl_meeting from '../assets/3d/tl-meeting.glb?inline'
import tl_task from '../assets/3d/tl-task.glb?inline'
import tl_done from '../assets/3d/tl-done.glb?inline'
import tl_insight from '../assets/3d/tl-insight.glb?inline'

export const MODELS = {
  avatar,
  island,
  mailbox,
  tree,
  moves,
  'quest-board': quest_board,
  podium: podium,
  'book-open': book_open,
  book: book,
  bookshelf: bookshelf,
  'star-3': star_3,
  'star-4': star_4,
  'star-5': star_5,
  'star-6': star_6,
  'star-8': star_8,
  orb: orb,
  'tl-note': tl_note,
  'tl-meeting': tl_meeting,
  'tl-task': tl_task,
  'tl-done': tl_done,
  'tl-insight': tl_insight
}
