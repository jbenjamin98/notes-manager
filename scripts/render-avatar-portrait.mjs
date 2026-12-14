// Renders the avatar's head-and-shoulders portrait (used in small places instead of the 3D model).
// Usage: node scripts/render-avatar-portrait.mjs <avatar.glb> <out.png> [size=320]
// Needs Playwright's Chromium (software WebGL is fine). The GLB may be the original or the
// optimized one (meshopt is decoded).
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

const [glb, out, size = '320'] = process.argv.slice(2)
if (!glb || !out) throw new Error('usage: render-avatar-portrait.mjs in.glb out.png [size]')
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const three = resolve('node_modules/three')
const files = {
  '/three.module.js': join(three, 'build/three.module.js'),
  '/three.core.js': join(three, 'build/three.core.js'),
  '/GLTFLoader.js': join(three, 'examples/jsm/loaders/GLTFLoader.js'),
  '/BufferGeometryUtils.js': join(three, 'examples/jsm/utils/BufferGeometryUtils.js'),
  '/SkeletonUtils.js': join(three, 'examples/jsm/utils/SkeletonUtils.js'),
  '/meshopt_decoder.module.js': join(three, 'examples/jsm/libs/meshopt_decoder.module.js')
}
const fix = (s) => s.replace(/from 'three'/g, "from './three.module.js'").replace(/'\.\.\/utils\//g, "'./")
const page = `<canvas id=c width=${size} height=${size}></canvas><script type=module>
import * as T from './three.module.js'
import { GLTFLoader } from './GLTFLoader.js'
import { MeshoptDecoder } from './meshopt_decoder.module.js'
const r = new T.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true })
r.setSize(${size}, ${size}); r.setClearColor(0x000000, 0)
const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/avatar.glb')
const s = new T.Scene()
s.add(new T.HemisphereLight(0xffffff, 0x8890b0, 2.4))
const d = new T.DirectionalLight(0xffffff, 2.2); d.position.set(1.5, 2, 3); s.add(d)
s.add(g.scene); g.scene.traverse(o => { o.frustumCulled = false })
const bones = {}; g.scene.traverse(o => { if (o.isBone) bones[o.name] = o })
const dn = (b, z) => { if (b) b.rotateZ(z) }
dn(bones.LeftArm, -1.2); dn(bones.RightArm, 1.2)
g.scene.updateMatrixWorld(true)
let box = new T.Box3(); g.scene.traverse(o => { if (o.isSkinnedMesh) { o.skeleton.update(); o.computeBoundingBox(); box.union(o.boundingBox) } })
// The skin's bounding box is in the file's centimetres; the armature's 0.01 scale makes the world 1.75 tall.
const k = box.max.y - box.min.y > 50 ? 0.01 : 1
const H = (box.max.y - box.min.y) * k
const head = new T.Vector3(0, H * 0.905, 0)
const cam = new T.PerspectiveCamera(24, 1, 0.05, 200)
cam.position.set(0, head.y, H * 1.0); cam.lookAt(head.x, head.y - H * 0.025, head.z)
r.render(s, cam)
window.__png = r.domElement.toDataURL('image/png')
</script>`
const srv = createServer((q, res) => {
  const u = q.url.split('?')[0]
  if (u === '/') { res.setHeader('content-type', 'text/html'); return res.end(page) }
  if (u === '/avatar.glb') return res.end(readFileSync(glb))
  const f = files[u]
  if (!f) { res.statusCode = 404; return res.end() }
  res.setHeader('content-type', 'text/javascript')
  res.end(fix(readFileSync(f, 'utf8')))
}).listen(0)
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] })
const p = await b.newPage()
p.on('pageerror', (e) => console.error('page error:', e.message))
await p.goto(`http://localhost:${srv.address().port}/`)
await p.waitForFunction(() => window.__png, null, { timeout: 60000 })
writeFileSync(out, Buffer.from((await p.evaluate(() => window.__png)).split(',')[1], 'base64'))
await b.close(); srv.close()
