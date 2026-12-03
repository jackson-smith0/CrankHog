import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { disposeTree } from './dispose'

/** Notes each thing that's told to let go of its GPU side. */
function watch(...things: THREE.EventDispatcher<{ dispose: object }>[]): Set<unknown> {
  const freed = new Set<unknown>()
  for (const t of things) t.addEventListener('dispose', () => freed.add(t))
  return freed
}

describe('disposeTree', () => {
  it('frees the geometry, materials and textures of every mesh, instanced ones included', () => {
    const texture = new THREE.Texture()
    const mat = new THREE.MeshStandardMaterial({ map: texture })
    const geo = new THREE.BoxGeometry()
    const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(), [new THREE.MeshBasicMaterial(), mat], 10)
    const group = new THREE.Group()
    group.add(new THREE.Mesh(geo, mat), trees)
    const root = new THREE.Scene()
    root.add(group, new THREE.HemisphereLight())
    const freed = watch(texture, mat, geo, trees.geometry, ...(trees.material as THREE.Material[]), trees)
    disposeTree(root)
    expect(freed).toEqual(new Set([texture, mat, geo, trees.geometry, ...(trees.material as THREE.Material[]), trees]))
  })

  it('frees lines and points too (a wheel’s spokes), and a skinned body’s bone texture', () => {
    const spokes = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial())
    const dots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
    const bone = new THREE.Bone()
    const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
    body.add(bone)
    body.bind(new THREE.Skeleton([bone]))
    const bones = body.skeleton.computeBoneTexture().boneTexture!
    const rig = new THREE.Group()
    rig.add(spokes, dots, body)
    const freed = watch(spokes.geometry, spokes.material, dots.geometry, dots.material, body.geometry, body.material, bones)
    disposeTree(rig)
    expect(freed).toEqual(new Set([spokes.geometry, spokes.material, dots.geometry, dots.material, body.geometry, body.material, bones]))
    expect(body.skeleton.boneTexture).toBeNull()
  })

  it('leaves alone what belongs to something else', () => {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial())
    const body = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshBasicMaterial())
    const root = new THREE.Group()
    root.add(body)
    body.add(face)
    const freed = watch(face.geometry, face.material, body.geometry, body.material)
    disposeTree(root, [face])
    expect(freed).toEqual(new Set([body.geometry, body.material]))
  })
})
