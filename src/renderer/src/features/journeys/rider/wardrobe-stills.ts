import * as THREE from 'three'
import { SKIN, type Look } from '@core/wardrobe'
import { RiderRig } from './rider-rig'

// Stills of the 3D rider for the wardrobe lab: one renderer, one rig at a
// time, posed mid-stroke and photographed from the side, three-quarter front
// and behind (the chase camera's view on the road).

export interface Still {
  side: string
  three: string
  chase: string
}

const W = 600
const H = 450
const VIEWS = {
  side: { pos: [-3.2, 1.15, 0.05], target: [0, 0.92, 0.05] },
  three: { pos: [-2.25, 1.45, 2.65], target: [0, 0.98, 0.05] },
  chase: { pos: [0.5, 1.8, -3.7], target: [0, 1.0, 0.1] },
} as const

export async function renderStills(outfits: { key: string; look: Look }[], onStill: (all: Record<string, Still>) => void): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(W, H)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#9cc7ec')
  scene.add(new THREE.HemisphereLight('#dfeeff', '#56603f', 2.1))
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4)
  sun.position.set(-0.5, 1, 0.3)
  scene.add(sun)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.9 }))
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)
  const camera = new THREE.PerspectiveCamera(30, W / H, 0.05, 100)
  const all: Record<string, Still> = {}
  for (const { key, look } of outfits) {
    const rig = await RiderRig.create({ jersey: look.jersey.base, shorts: look.pants.base, skin: SKIN, helmet: look.helmet.shell, frame: look.bike.colour }, look)
    scene.add(rig.root)
    // mid-stroke, with the near (left) pedal coming over the top
    for (let i = 0; i < 4; i++) rig.update(0.25, { cadence: 0, speedMps: 0, standing: false, grip: 'hoods', effort: 0.8 })
    Object.assign(rig as unknown as { crank: number; crankRate: number }, { crank: 0.9, crankRate: 0 })
    rig.update(0.001, { cadence: 0.0001, speedMps: 0, standing: false, grip: 'hoods', effort: 0.8 })
    const shot = (v: keyof typeof VIEWS) => {
      const [x, y, z] = VIEWS[v].pos
      const [tx, ty, tz] = VIEWS[v].target
      camera.position.set(x, y, z)
      camera.lookAt(tx, ty, tz)
      renderer.render(scene, camera)
      return renderer.domElement.toDataURL('image/jpeg', 0.88)
    }
    all[key] = { side: shot('side'), three: shot('three'), chase: shot('chase') }
    rig.dispose()
    onStill(all)
    await new Promise((r) => setTimeout(r, 0))
  }
  renderer.dispose()
}
