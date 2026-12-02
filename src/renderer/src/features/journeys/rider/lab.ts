import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RiderRig, type RiderMotion } from './rider-rig'

// The rider lab (rider-lab.html, dev only): one rider on a plane with an orbit
// camera, to tune the motion without the map. `window.lab` changes what they
// do; `lab.view('side' | 'back' | 'front' | 'top')` moves the camera;
// `lab.hold(angle)` freezes the cranks at an angle (radians from the top).

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(window.devicePixelRatio)
renderer.setSize(window.innerWidth, window.innerHeight)
document.body.append(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#9cc7ec')
scene.add(new THREE.HemisphereLight('#dfeeff', '#56603f', 2.1))
const sun = new THREE.DirectionalLight('#fff4e0', 2.4)
sun.position.set(-0.5, 1, 0.3)
scene.add(sun)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.9 }))
ground.rotation.x = -Math.PI / 2
scene.add(ground, new THREE.GridHelper(40, 80, '#777', '#5a5d62'))

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 200)
const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 0.85, 0.1)
const VIEWS = { side: [-3.2, 1.0, 0.1], back: [0, 1.6, -4.2], front: [0.4, 1.2, 3.4], top: [0, 4.5, 0.2], chase: [0, 2.3, -5.4] } as const
const view = (name: keyof typeof VIEWS) => {
  const [x, y, z] = VIEWS[name]
  camera.position.set(x, y, z)
  controls.update()
}
view((new URLSearchParams(location.search).get('view') as keyof typeof VIEWS) ?? 'side')

const motion: RiderMotion = { cadence: 90, speedMps: 9, standing: false, grip: 'hoods', effort: 0.8 }
let held: number | null = null
let rig: RiderRig | null = null
const lab = {
  motion,
  get rig() {
    return rig
  },
  view,
  hold: (angle: number | null) => {
    held = angle
  },
}
Object.assign(window, { lab })

void RiderRig.create({ jersey: '#2f5bd3', shorts: '#17191e', skin: '#d6a483', helmet: '#f3f3f0', frame: '#1e2128' }).then((r) => {
  rig = r
  scene.add(r.root)
})

const panel = document.getElementById('panel')!
let last = performance.now()
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  if (rig) {
    // holding freezes the cranks only: everything else (grips, standing, breathing) carries on
    if (held !== null) Object.assign(rig as unknown as { crank: number; crankRate: number }, { crank: held, crankRate: 0 })
    rig.update(dt, motion)
  }
  panel.textContent = `cadence ${motion.cadence} · ${motion.standing ? 'standing' : 'seated'} · ${motion.grip} · effort ${motion.effort}${held === null ? '' : ` · held at ${held.toFixed(2)}`}`
  controls.update()
  renderer.render(scene, camera)
})

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})
