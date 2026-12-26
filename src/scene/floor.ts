import * as THREE from 'three'
import type { FloorKind } from '../model'

export function floorTexture(kind: FloorKind) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const g = canvas.getContext('2d')!
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  if (kind === 'carpet') {
    g.fillStyle = '#b9b2a9'; g.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 60000; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.09)' : 'rgba(40,30,30,.09)'; g.fillRect(rnd() * 1024, rnd() * 1024, 3, 3) }
  } else if (kind === 'tile') {
    g.fillStyle = '#a9aba6'; g.fillRect(0, 0, 1024, 1024)
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { g.fillStyle = `hsl(45 9% ${83 + rnd() * 5}%)`; g.fillRect(x * 256 + 3, y * 256 + 3, 250, 250) }
  } else {
    const [h, s, l] = kind === 'oak' ? [32, 40, 58] : [22, 36, 33]
    for (let row = 0; row < 8; row++) {
      const shift = rnd() * 512
      for (let n = -1; n < 3; n++) {
        const x = n * 512 + shift, y = row * 128
        // Same seed for wrapped planks would need bookkeeping; keep tone range small so the seam is invisible.
        g.fillStyle = `hsl(${h} ${s}% ${l + rnd() * 7 - 3.5}%)`; g.fillRect(x, y, 512, 128)
        g.strokeStyle = 'rgba(60,30,10,.07)'; g.lineWidth = 2
        for (let k = 0; k < 7; k++) { const gy = y + rnd() * 124; g.beginPath(); g.moveTo(x, gy); g.bezierCurveTo(x + 170, gy + rnd() * 10 - 5, x + 340, gy + rnd() * 10 - 5, x + 512, gy); g.stroke() }
        g.fillStyle = 'rgba(40,20,8,.4)'; g.fillRect(x, y, 3, 128)
      }
      g.fillStyle = 'rgba(40,20,8,.4)'; g.fillRect(0, row * 128, 1024, 3)
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
