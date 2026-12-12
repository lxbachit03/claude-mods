// The Hand-offs pane's mascot: the same pixel Claude in a blue cap as the Sub-agent Router's
// dispatcher, now reading. A page stands next to it with five lines of text. While the helper reads
// a file or a result the eyes scan from side to side and the lines light up one by one.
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

function draw(groups: { cls?: string; layers: Layer[] }[], css: string, width: number, height: number) {
  const body = groups
    .map(g => {
      const solid = g.layers.filter(l => l.outline !== false).flatMap(l => l.px)
      const inner = rects(ring(solid), INK) + g.layers.map(l => rects(l.px, l.color)).join('')
      return g.cls ? `<g class="${g.cls}">${inner}</g>` : inner
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W + 2} ${H + 2}" width="${width}" height="${height}" shape-rendering="crispEdges">${css ? `<style>${css}</style>` : ''}${body}</svg>`
}

// The five text lines on the page: [row, first column, last column].
const LINES: [number, number, number][] = [
  [4, 15, 19],
  [6, 15, 20],
  [8, 15, 18],
  [10, 15, 20],
  [12, 15, 19],
]

const ANIMATED = [
  '.eyes{animation:scan .9s steps(1) infinite alternate}',
  '@keyframes scan{from{transform:translateX(0)}to{transform:translateX(1px)}}',
  '.l0,.l1,.l2,.l3,.l4{animation:lit 2.5s steps(1) infinite;opacity:.3}',
  '.l1{animation-delay:.5s}.l2{animation-delay:1s}.l3{animation-delay:1.5s}.l4{animation-delay:2s}',
  '@keyframes lit{0%{opacity:1}20%{opacity:.3}100%{opacity:.3}}',
  '@media (prefers-reduced-motion: reduce){.eyes,.l0,.l1,.l2,.l3,.l4{animation:none;opacity:1}}',
].join('')

const cache = new Map<string, string>()

/**
 * A thin bar for a card whose notes are being written: a teal block slides to and fro along a
 * grey track. It stands still where the person asked for reduced motion.
 */
export function readingBarSvg(width = 240, height = 15): string {
  const key = `bar:${width}:${height}`
  const hit = cache.get(key)
  if (hit) return hit
  const css = [
    '.run{animation:run 1.1s ease-in-out infinite alternate}',
    '@keyframes run{from{transform:translateX(0)}to{transform:translateX(34px)}}',
    '@media (prefers-reduced-motion: reduce){.run{animation:none;transform:translateX(17px)}}',
  ].join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 3" width="${width}" height="${height}" shape-rendering="crispEdges"><style>${css}</style><rect x="0" y="1" width="48" height="1" fill="${LINE_OFF}" opacity=".45"/><g class="run"><rect x="0" y="0" width="14" height="3" fill="${LINE_ON}"/></g></svg>`
  cache.set(key, svg)
  return svg
}

/**
 * The reader. `working` adds the scanning eyes and the lines lighting in turn; standing still,
 * the lines stay grey.
 */
export function readerSvg(working: boolean, width = 72, height = 48): string {
  const key = `${working}:${width}:${height}`
  const hit = cache.get(key)
  if (hit) return hit
  const body: Layer[] = [
    { color: CLAUDE, px: [...block(3, 5, 10, 12), [2, 8], [2, 9], [11, 9], [12, 9]] },
    { color: CAP, px: [...block(4, 2, 9, 4), ...span(4, 2, 3)] },
    { color: CLAUDE, px: [[4, 13], [4, 14], [9, 13], [9, 14]] },
  ]
  const eyes: Layer[] = [{ color: INK, px: [[5, 7], [5, 8], [8, 7], [8, 8]], outline: false }]
  // The page, with its top right corner cut.
  const page: Layer[] = [{ color: PAPER, px: block(13, 2, 21, 14).filter(([x, y]) => !(x === 21 && y === 2)) }]
  const lines = LINES.map(([y, from, to], i) => ({
    cls: working ? `l${i}` : undefined,
    layers: [{ color: working ? LINE_ON : LINE_OFF, px: span(y, from, to), outline: false }],
  }))
  const svg = draw([{ layers: body }, { cls: working ? 'eyes' : undefined, layers: eyes }, { layers: page }, ...lines], working ? ANIMATED : '', width, height)
  cache.set(key, svg)
  return svg
}
