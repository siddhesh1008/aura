/** Nanoleaf wall panels: what Aura's server tells the browser about them, and how to draw their pattern. */

/** One piece on the wall. Its middle is in millimetres with y pointing up, as the panels report it. */
export interface Panel { id: number; x: number; y: number; o: number; kind: number }
export interface Scene { name: string; colours: string[]; moves: boolean }
/** What the panels show. The colours of a moving scene are its palette, because panels don't report them live. */
export type Look =
  | { kind: 'solid'; colour: string }
  | { kind: 'fixed'; colours: Record<number, string> }
  | { kind: 'moving'; colours: string[] }
  | { kind: 'unknown' }
export interface PanelSet {
  id: string; name: string; model: string; host: string
  online: boolean; error: string
  on: boolean; brightness: number
  /** The chosen scene, or empty when the colours were set some other way. */
  scene: string; scenes: Scene[]; look: Look
  panels: Panel[]
  /** How far the pattern is turned clockwise, in degrees: by the Nanoleaf app, and on top of that in Aura. */
  turned: number; spin: number
}
export type PanelAction = { do: 'power'; on: boolean } | { do: 'brightness'; pct: number } | { do: 'scene'; name: string }
export const SETS_MAX = 10, SPIN_STEP = 15

type Point = [number, number]
/** Corners and side length of each kind. Any other kind is drawn as a dot, so a new product still shows up in the right place. */
const FACES: Record<number, { corners: number; side: number }> = {
  0: { corners: 3, side: 150 }, // Light Panels
  2: { corners: 4, side: 100 }, 3: { corners: 4, side: 100 }, 4: { corners: 4, side: 100 }, // Canvas
  7: { corners: 6, side: 67 }, 8: { corners: 3, side: 134 }, 9: { corners: 3, side: 67 }, // Shapes
  14: { corners: 6, side: 134 }, // Elements
}
const ELEMENTS_CORNER = 15, CONNECTOR = 16, BAR = 17, HALF_BAR = 18, BAR_LENGTH = 154
/** Controllers and plugs, which don't light up. */
const UNLIT = new Set([1, 12, 19, 20])

export interface Piece { key: string; id: number; form: 'face' | 'part' | 'bar' | 'joint' | 'dot'; points: Point[] }
export interface Pattern { pieces: Piece[]; x: number; y: number; w: number; h: number }

const rad = (deg: number) => (deg * Math.PI) / 180
const inner = ({ corners, side }: { corners: number; side: number }) => side / (2 * Math.tan(Math.PI / corners))
const between = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** The angle of a piece's first corner. Pieces that touch share an edge, which is more certain than the reported angle. */
function firstCorner(p: Panel, all: Panel[]): number {
  const face = FACES[p.kind], half = 180 / face.corners
  let best = 0.05, angle: number | undefined
  for (const q of all) {
    const other = FACES[q.kind]
    if (q === p || !other) continue
    const apart = inner(face) + inner(other), off = Math.abs(Math.hypot(q.x - p.x, q.y - p.y) - apart) / apart
    if (off < best) { best = off; angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI - half }
  }
  return angle ?? ({ 3: 90, 4: 45 }[face.corners] ?? 0) + p.o
}

function piecesOf(panels: Panel[]): Piece[] {
  const out: Piece[] = []
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i], face = FACES[p.kind], add = (form: Piece['form'], points: Point[], id = p.id) => out.push({ key: `${i}-${out.length}`, id, form, points })
    if (UNLIT.has(p.kind)) continue
    if (face) {
      const from = firstCorner(p, panels), r = face.side / (2 * Math.sin(Math.PI / face.corners))
      add('face', Array.from({ length: face.corners }, (_, n) => { const a = rad(from + (n * 360) / face.corners); return [p.x + r * Math.cos(a), p.y + r * Math.sin(a)] }))
    } else if (p.kind === ELEMENTS_CORNER && panels.slice(i, i + 6).filter((q) => q.kind === p.kind).length === 6) {
      // Six lights, one in each corner of the same hexagon.
      const six = panels.slice(i, i + 6), mid: Point = [six.reduce((s, q) => s + q.x, 0) / 6, six.reduce((s, q) => s + q.y, 0) / 6]
      six.sort((a, b) => Math.atan2(a.y - mid[1], a.x - mid[0]) - Math.atan2(b.y - mid[1], b.x - mid[0]))
      six.forEach((q, n) => { const at: Point = [q.x, q.y], l = six[(n + 5) % 6], r = six[(n + 1) % 6]; add('part', [between([l.x, l.y], at), at, between(at, [r.x, r.y]), mid], q.id) })
      i += 5
    } else if (p.kind === BAR) {
      const dx = (Math.cos(rad(p.o)) * BAR_LENGTH) / 2, dy = (Math.sin(rad(p.o)) * BAR_LENGTH) / 2
      add('bar', [[p.x - dx, p.y - dy], [p.x + dx, p.y + dy]])
    } else if (p.kind === HALF_BAR && panels[i + 1]?.kind === HALF_BAR && (panels[i + 1].x !== p.x || panels[i + 1].y !== p.y)) {
      // Two lights, one in each half of the same bar.
      const q = panels[++i], mid = between([p.x, p.y], [q.x, q.y]), far = Math.hypot(q.x - p.x, q.y - p.y), dx = ((q.x - p.x) / far) * (BAR_LENGTH / 2), dy = ((q.y - p.y) / far) * (BAR_LENGTH / 2)
      add('bar', [[mid[0] - dx, mid[1] - dy], mid]); add('bar', [mid, [mid[0] + dx, mid[1] + dy]], q.id)
    } else add(p.kind === CONNECTOR ? 'joint' : 'dot', [[p.x, p.y]])
  }
  return out
}

/** The pattern as it hangs on the wall, ready to draw: y points down here. */
export function patternOf(panels: Panel[], turned = 0): Pattern {
  const a = rad(-turned), cos = Math.cos(a), sin = Math.sin(a)
  const pieces = piecesOf(panels).map((p) => ({ ...p, points: p.points.map(([x, y]): Point => [x * cos - y * sin, -(x * sin + y * cos)]) }))
  const all = pieces.flatMap((p) => p.points), xs = all.map((p) => p[0]), ys = all.map((p) => p[1])
  if (!all.length) return { pieces, x: 0, y: 0, w: 1, h: 1 }
  const x = Math.min(...xs), y = Math.min(...ys)
  return { pieces, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
