// The models are bundled as data URLs (no file or network fetch, which the app's CSP and file://
// pages do not allow). Each is meshopt-compressed with WebP textures: see scripts/optimize-3d.mjs.
import avatar from '../assets/3d/avatar.glb?inline'
import island from '../assets/3d/island.glb?inline'
import mailbox from '../assets/3d/mailbox.glb?inline'
import tree from '../assets/3d/tree.glb?inline'
import moves from '../assets/3d/moves.glb?inline'

export const MODELS = { avatar, island, mailbox, tree, moves }
