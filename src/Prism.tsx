import { useEffect, useRef } from 'react'

const TAU = 2 * Math.PI
// Draw a radial interference pattern once at high resolution. Motion uses the compositor.
function draw(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!
  const n = (canvas.width = canvas.height = 1000)
  c.translate(n / 2, n / 2)
  c.scale(3.8, 3.8)
  c.globalCompositeOperation = 'lighter'
  const colors = [
    '#6c53ff',
    '#9551ff',
    '#ec5aff',
    '#a966ff',
    '#4e62f9',
    '#246eff',
    '#0fcdf1',
    '#22dfed',
    '#6c53ff',
  ]
  const gradient = c.createConicGradient(-Math.PI / 2, 0, 0)
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color))
  c.strokeStyle = gradient
  c.fillStyle = gradient
  const petals = 8
  const point = (r: number, t: number) => [r * Math.cos(t), r * Math.sin(t)] as const
  function ribbon(
    count: number,
    alpha: number,
    width: number,
    fn: (u: number, t: number) => readonly [number, number],
  ) {
    c.lineWidth = width
    c.globalAlpha = alpha
    for (let i = 0; i <= count; i++) {
      c.beginPath()
      for (let k = 0; k <= 800; k++) c.lineTo(...fn(i / count, (k * TAU) / 800))
      c.closePath()
      c.stroke()
    }
  }
  // Two counter-rotating folds, with light accumulating at the creases.
  ribbon(112, 0.143, 0.3, (u, t) => {
    const l = Math.cos(t * petals),
      r = 55 + 15 * u + (32 - 16 * u) * l + 8 * Math.sin(Math.PI * u * 2)
    return point(r, t + 0.41 * u + 0.085 * Math.sin(t * petals + 0.8 + u * 3))
  })
  ribbon(105, 0.145, 0.26, (u, t) => {
    const l = Math.cos(t * petals),
      r = 43 + 22 * u + (17 + 10 * u) * l
    return point(r, t - 0.29 * u + 0.09 * Math.sin(t * petals - 1 + u * 4))
  })
  ribbon(90, 0.22, 0.25, (u, t) => {
    const l = Math.cos(t * petals),
      r = 21 + 27 * u + (5 + 16 * u) * l
    return point(r, t - 0.32 + 0.5 * u + 0.095 * Math.sin(t * petals + 3 * u))
  })
  ribbon(72, 0.26, 0.27, (u, t) =>
    point(8 + 18 * u + (2 + 11 * u) * Math.cos(t * petals), t + 0.15 - 0.41 * u),
  )
  ribbon(36, 0.1, 0.22, (u, t) =>
    point(74 + 17 * u + (26 - 13 * u) * Math.cos(t * petals), t + 0.2 - 0.38 * u),
  )
  // Prismatic beads of light
  let seed = 62
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < 7200; i++) {
    const theta = random() * TAU
    const radius = 9 + Math.pow(random(), 0.65) * 117
    const [x, y] = point(radius, theta)
    const size = Math.pow(random(), 5) * 0.77 + 0.07
    c.globalAlpha = random() * (radius > 87 ? 0.45 : 0.8)
    c.beginPath()
    c.arc(x, y, size, 0, TAU)
    c.fill()
  }
  c.globalAlpha = 1
  const core = c.createRadialGradient(0, 0, 1, 0, 0, 25)
  core.addColorStop(0, '#ecfaff')
  core.addColorStop(0.2, '#baacff')
  core.addColorStop(0.55, '#715cff80')
  core.addColorStop(1, '#714aff00')
  c.fillStyle = core
  c.fillRect(-25, -25, 50, 50)
}
export default function Prism() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    draw(ref.current!)
  }, [])
  return (
    <div className="prism" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  )
}
