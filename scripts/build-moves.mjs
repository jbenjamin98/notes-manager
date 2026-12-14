// Builds assets/3d/moves.glb: the run and walk clips from the Meshy "armature" exports, with only
// rotation tracks (plus the hips' own translation), so they play on the avatar's identical skeleton.
// Usage: node scripts/build-moves.mjs <running-armature.glb> <walking-armature.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { prune } from '@gltf-transform/functions'

const [run, walk, out] = process.argv.slice(2)
if (!run || !walk || !out) throw new Error('usage: build-moves.mjs run.glb walk.glb out.glb')
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(run)
const other = await io.read(walk)
const root = doc.getRoot()
// Drop the mesh and the long-name clip; keep the skeleton nodes the clip targets.
for (const m of root.listMeshes()) m.dispose()
for (const s of root.listSkins()) s.dispose()
const keep = (a, name) => {
  a.setName(name)
  for (const c of a.listChannels()) {
    const p = c.getTargetPath()
    const n = c.getTargetNode()?.getName()
    if (p === 'scale' || (p === 'translation' && n !== 'Hips')) {
      const s = c.getSampler()
      c.dispose()
      s?.dispose()
    }
  }
}
keep(root.listAnimations()[0], 'run')
// Copy the walk channels onto the same nodes (same skeleton, matched by name).
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]))
const walkAnim = other.getRoot().listAnimations()[0]
const a = doc.createAnimation('walk')
for (const c of walkAnim.listChannels()) {
  const p = c.getTargetPath()
  const n = c.getTargetNode()?.getName()
  if (p === 'scale' || (p === 'translation' && n !== 'Hips')) continue
  const target = byName.get(n)
  if (!target) continue
  const s = c.getSampler()
  const input = doc.createAccessor().setType('SCALAR').setArray(s.getInput().getArray().slice())
  const output = doc
    .createAccessor()
    .setType(s.getOutput().getType())
    .setArray(s.getOutput().getArray().slice())
  const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(s.getInterpolation())
  a.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(p).setSampler(sampler))
}
await doc.transform(prune({ keepLeaves: true }))
await io.write(out, doc)
console.log('wrote', out, root.listAnimations().map((x) => `${x.getName()}:${x.listChannels().length}`).join(' '))
