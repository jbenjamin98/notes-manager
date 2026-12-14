// Shrinks the raw GLB models for the 3D view: weld + simplify, WebP textures, meshopt compression.
// Usage: node scripts/optimize-3d.mjs <input.glb> <output.glb> [maxTextureSize=1024] [targetTriangles]
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, EXTTextureWebP, KHRMaterialsUnlit } from '@gltf-transform/extensions'
import { dedup, prune, weld, simplify, textureCompress, quantize, reorder } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const [input, output, maxTex = '1024', target] = process.argv.slice(2)
if (!input || !output) throw new Error('usage: optimize-3d.mjs in.glb out.glb [maxTex] [triangles]')
await MeshoptEncoder.ready
await MeshoptSimplifier.ready
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMaterialsUnlit])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const tris = () =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0)
const before = tris()
const steps = [dedup(), weld()]
if (target && before > Number(target))
  steps.push(simplify({ simplifier: MeshoptSimplifier, ratio: Number(target) / before, error: 0.01 }))
steps.push(
  prune(),
  reorder({ encoder: MeshoptEncoder }),
  quantize(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+maxTex, +maxTex], quality: 80 })
)
await doc.transform(...steps)
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(output, doc)
console.log(`${input} -> ${output}: ${Math.round(before)} -> ${Math.round(tris())} triangles`)
