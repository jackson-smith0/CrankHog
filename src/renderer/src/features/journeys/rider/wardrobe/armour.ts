import * as THREE from 'three'
import type { Look } from '@core/wardrobe'

// Armour that's more than paint: bronze greaves down the shins, and the
// breastplate's iron plates over the shoulders. Each piece is built where its
// bone is in the rest pose and handed to that bone, so it moves with the body.

export interface ArmourPiece {
  bone: string
  mesh: THREE.Object3D
}

/** Rest-pose joint positions, m: knee, ankle and shoulder (left side; the right mirrors x). */
const KNEE = new THREE.Vector3(0.114, 0.542, -0.036)
const ANKLE_Y = 0.1
const SHOULDER = new THREE.Vector3(0.212, 1.455, -0.065)

export function buildArmour(look: Look): ArmourPiece[] {
  const out: ArmourPiece[] = []
  if (look.pants.pattern === 'greaves') {
    const metal = new THREE.MeshStandardMaterial({ color: look.pants.trim, roughness: 0.38, metalness: 0.4, side: THREE.DoubleSide })
    for (const s of ['l', 'r'] as const) {
      const sx = s === 'l' ? 1 : -1
      const h = KNEE.y - ANKLE_Y - 0.04
      // round the front of the shin, wider at the calf
      const greave = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.047, h, 18, 1, true, -Math.PI * 0.62, Math.PI * 1.24), metal)
      greave.position.set(sx * KNEE.x, ANKLE_Y + 0.02 + h / 2, KNEE.z + 0.012)
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 8, -Math.PI * 0.5, Math.PI, 0, Math.PI * 0.6), metal)
      knee.rotation.x = Math.PI / 2
      knee.position.set(sx * KNEE.x, KNEE.y + 0.01, KNEE.z + 0.03)
      const g = new THREE.Group()
      g.add(greave, knee)
      out.push({ bone: `calf_${s}`, mesh: g })
    }
  }
  if (look.jersey.pattern === 'lorica') {
    const iron = new THREE.MeshStandardMaterial({ color: look.jersey.base, roughness: 0.4, metalness: 0.45, side: THREE.DoubleSide })
    for (const s of ['l', 'r'] as const) {
      const sx = s === 'l' ? 1 : -1
      const g = new THREE.Group()
      // three overlapping bands curving over the top of the shoulder and down the upper arm
      for (let i = 0; i < 3; i++) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.068 - i * 0.004, 0.068 - i * 0.004, 0.05, 18, 1, true, 0, Math.PI), iron)
        band.rotation.set(0, 0, Math.PI / 2)
        band.position.set(sx * (SHOULDER.x - 0.035 + i * 0.04), SHOULDER.y + 0.005 - i * 0.008, SHOULDER.z + 0.005)
        g.add(band)
      }
      out.push({ bone: `upperarm_${s}`, mesh: g })
    }
  }
  return out
}
