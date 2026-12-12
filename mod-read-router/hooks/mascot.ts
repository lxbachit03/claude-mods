// The Hand-offs pane's mascot: the same pixel Claude in a blue cap as the Sub-agent Router's
// dispatcher, now reading. A page stands next to it with five lines of text. While the helper writes
// notes the pane redraws the mascot several times a second with a new `frame`: the eyes scan from
// side to side, Claude bobs, and the lines of the page light up one by one. Each frame is a still
// picture, so the movement does not depend on the host running animations inside an SVG.
// Drawn in the style of mod-subagent-router's mascot (modified MIT code, see LICENSE).

type Px = [x: number, y: number]
type Layer = { color: string; px: Px[]; outline?: boolean }

const CLAUDE = '#d97757'
const INK = '#2b1d16'
const CAP = '#2563eb'
const PAPER = '#fafaf9'
const LINE_OFF = '#a8a29e'
const LINE_ON = '#0d9488'

const W = 24
const H = 16

const span = (y: number, from: number, to: number): Px[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as Px)
const block = (x0: number, y0: number, x1: number, y1: number): Px[] => {
  const out: Px[] = []
  for (let y = y0; y <= y1; y++) out.push(...span(y, x0, x1))
  return out
}
const shift = (px: Px[], dx: number, dy: number): Px[] => px.map(([x, y]) => [x + dx, y + dy] as Px)

/** One-pixel dark ring round a set of pixels, so the drawing reads on light and dark. */
function ring(px: Px[]): Px[] {
  const has = new Set(px.map(([x, y]) => `${x},${y}`))
  const out = new Map<string, Px>()
  for (const [x, y] of px) {
    for (const p of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as Px[]) {
      const k = `${p[0]},${p[1]}`
      if (!has.has(k)) out.set(k, p)
    }
  }
  return [...out.values()]
}

const rects = (px: Px[], color: string) => px.map(([x, y]) => `<rect x="${x + 1}" y="${y + 1}" width="1" height="1" fill="${color}"/>`).join('')

function draw(groups: { layers: Layer[] }[], width: number, height: number) {
  const body = groups
    .map(g => {
      const solid = g.layers.filter(l => l.outline !== false).flatMap(l => l.px)
      return rects(ring(solid), INK) + g.layers.map(l => rects(l.px, l.color)).join('')
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W + 2} ${H + 2}" width="${width}" height="${height}" shape-rendering="crispEdges">${body}</svg>`
}

// The five text lines on the page: [row, first column, last column].
const LINES: [number, number, number][] = [
  [4, 15, 19],
  [6, 15, 20],
  [8, 15, 18],
  [10, 15, 20],
  [12, 15, 19],
]

/** How many different pictures one cycle of the animation has. */
export const FRAMES = 10

const cache = new Map<string, string>()

/**
 * The reader. Standing still (`working` false) the eyes look ahead and the lines are grey.
 * Working, `frame` (any whole number; it wraps at FRAMES) picks the picture: the eyes move one
 * pixel to and fro every frame, Claude steps down one pixel on every other pair of frames, and the
 * line `frame` mod 5 of the page is lit.
 */
export function readerSvg(working: boolean, frame = 0, width = 72, height = 48): string {
  const f = working ? ((Math.trunc(frame) % FRAMES) + FRAMES) % FRAMES : -1
  const key = `${f}:${width}:${height}`
  const hit = cache.get(key)
  if (hit) return hit
  const eyeDx = f >= 0 ? f % 2 : 0
  const bob = f >= 0 && f % 4 >= 2 ? 1 : 0
  const lit = f >= 0 ? f % LINES.length : -1
  const body: Layer[] = [
    { color: CLAUDE, px: shift([...block(3, 5, 10, 12), [2, 8], [2, 9], [11, 9], [12, 9]], 0, bob) },
    { color: CAP, px: shift([...block(4, 2, 9, 4), ...span(4, 2, 3)], 0, bob) },
    { color: CLAUDE, px: shift([[4, 13], [4, 14], [9, 13], [9, 14]], 0, bob) },
  ]
  const eyes: Layer[] = [{ color: INK, px: shift([[5, 7], [5, 8], [8, 7], [8, 8]], eyeDx, bob), outline: false }]
  // The page, with its top right corner cut.
  const page: Layer[] = [{ color: PAPER, px: block(13, 2, 21, 14).filter(([x, y]) => !(x === 21 && y === 2)) }]
  const lines = LINES.map(([y, from, to], i) => ({ layers: [{ color: i === lit ? LINE_ON : LINE_OFF, px: span(y, from, to), outline: false }] }))
  const svg = draw([{ layers: body }, { layers: eyes }, { layers: page }, ...lines], width, height)
  cache.set(key, svg)
  return svg
}
