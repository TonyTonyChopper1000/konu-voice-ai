import { Euler, Matrix4, PerspectiveCamera, Vector3 } from 'three'

// Project into the waveform canvas so the scene also works without WebGL.
export function createOrb() {
  const camera = new PerspectiveCamera(36, 1, 0.1, 10)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const rotation = new Matrix4()
  const angles = new Euler()
  const point = new Vector3()
  const stars = Array.from({ length: 480 }, (_, i) => {
    const y = 1 - (i + 0.5) / 240
    const r = Math.sqrt(1 - y * y)
    return new Vector3(r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4))
  })

  return (ctx: CanvasRenderingContext2D, width: number, height: number, time: number, level: number, tilt: number) => {
    const scale = Math.min(width, height) * (0.44 + level * 0.055)
    rotation.makeRotationFromEuler(angles.set(0.35 * Math.sin(time) + tilt, time * 0.85, -0.45))
    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = '#7ddcff'
    for (const star of stars) {
      point.copy(star).applyMatrix4(rotation)
      const depth = (point.z + 1) / 2
      point.project(camera)
      ctx.globalAlpha = 0.14 + depth * 0.7
      ctx.beginPath()
      ctx.arc(point.x * scale, -point.y * scale, 0.55 + depth, 0, Math.PI * 2)
      ctx.fill()
    }

    // Two bright moving tips leave tapered trails on inclined orbits.
    for (const side of [-1, 1]) {
      ctx.fillStyle = side === 1 ? '#ff75b5' : '#75efff'
      rotation.makeRotationFromEuler(angles.set(tilt + 0.24 * Math.sin(time), 0, side * 0.62, 'ZXY'))
      for (let i = 80; i >= 0; i--) {
        const a = side * (time * 1.9 - i * 0.025) + side * 0.7
        point.set(1.12 * Math.cos(a), 0.35 * Math.sin(a), Math.sin(a)).applyMatrix4(rotation)
        const depth = (point.z + 1) / 2
        point.project(camera)
        const fade = 1 - i / 81
        ctx.globalAlpha = fade * (0.35 + depth * 0.65)
        ctx.beginPath()
        ctx.arc(point.x * scale, -point.y * scale, i ? 1.6 * fade : 3 + depth, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }
}
