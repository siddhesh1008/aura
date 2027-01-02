import { afterEach, expect, test, vi } from 'vitest'
import { patternOf, type Panel } from '../../src/panels'
import { createPanels } from './index'
import { readFrames, readHost } from './device'
import { fakePanels, LAYOUTS } from './fake'

const open: (() => void)[] = []
afterEach(() => { open.splice(0).reverse().forEach((f) => f()) })
const wall = async (o = {}) => { const w = await fakePanels(o); open.push(w.stop); return w }
function server(stored?: unknown) {
  let saved: any = stored
  const s = createPanels(stored, (d) => { saved = structuredClone(d) }, () => {}, 200)
  open.push(s.close)
  return { ...s, saved: () => saved, one: () => s.view()[0] }
}
const spots = (name: string, skip: number[] = []): Panel[] => LAYOUTS[name].spots.filter((s) => !skip.includes(s.shapeType)).map((s) => ({ id: s.panelId, x: s.x, y: s.y, o: s.o, kind: s.shapeType }))
const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3

test('pairs only when the button was held, and never shows the key', async () => {
  const w = await wall(), s = server()
  await expect(s.add({ host: w.host })).rejects.toThrow('Hold the power button')
  expect(s.view()).toEqual([])
  w.button()
  await s.add({ host: w.host, name: 'Desk' })
  expect(s.one()).toMatchObject({ name: 'Desk', model: 'NL42', online: true, on: true, brightness: 60, scene: 'Sunset', look: { kind: 'moving' } })
  expect(s.one().panels).toHaveLength(10)
  expect(s.saved()[0].key).toMatch(/^test-key/)
  expect(JSON.stringify(s.view())).not.toMatch(/test-key|"serial"/)
})

test('uses one key only, and gives back just its own', async () => {
  const w = await wall(), s = server()
  w.button()
  await s.add({ host: w.host })
  await expect(s.add({ host: w.host })).rejects.toThrow('already here')
  expect([...w.keys]).toEqual(['apple-and-others', 'test-key-S1-1'])
  expect(await s.remove({ id: s.one().id })).toEqual({ returned: true })
  expect([...w.keys]).toEqual(['apple-and-others'])
  expect(s.saved()).toEqual([])
})

test('the same panels at a new address keep their name and a single key', async () => {
  const before = await wall({ serial: 'S9' }), s = server()
  before.button()
  await s.add({ host: before.host, name: 'Desk' })
  const { id } = s.one(), after = await wall({ serial: 'S9' })
  after.button(); after.keys.add('test-key-S9-1'); before.stop()
  // The pretend panels would hand out the same key again, so use up the first number.
  await fetch(`http://${after.host}/api/v1/new`, { method: 'POST' })
  await s.add({ host: after.host })
  expect(s.view()).toHaveLength(1)
  expect(s.one()).toMatchObject({ id, name: 'Desk', host: after.host })
  expect([...after.keys]).toEqual(['apple-and-others', 'test-key-S9-2'])
})

test('switches, dims and changes scenes, and follows other apps', async () => {
  const w = await wall(), s = server()
  w.button(); await s.add({ host: w.host })
  const { id } = s.one()
  await s.act({ id, action: { do: 'brightness', pct: 250 } })
  await vi.waitFor(() => expect(s.one().brightness).toBe(100))
  await s.act({ id, action: { do: 'scene', name: 'Three colours' } })
  await vi.waitFor(() => expect(s.one().look).toMatchObject({ kind: 'fixed', colours: { 1000: '#ff5a1e', 1001: '#2878ff' } }))
  await s.act({ id, action: { do: 'power', on: false } })
  await vi.waitFor(() => expect(s.one().on).toBe(false))
  for (const action of [{ do: 'scene', name: 'Nope' }, { do: 'power', on: 'yes' }, { do: 'reset' }, undefined]) await expect(s.act({ id, action })).rejects.toThrow('can’t do that')
  w.change({ on: true, select: '*Solid*', colorMode: 'hs' })
  await vi.waitFor(() => expect(s.one()).toMatchObject({ on: true, scene: '', look: { kind: 'solid', colour: '#00ff00' } }))
  w.change({ select: '*ExtControl*' })
  await vi.waitFor(() => expect(s.one().look).toEqual({ kind: 'unknown' }))
})

test('keeps the pattern while the panels are away, and says when the key was refused', async () => {
  const w = await wall(), first = server()
  w.button(); await first.add({ host: w.host }); first.change({ id: first.one().id, spin: -15, name: '  ' })
  const kept = first.saved(); first.close()
  const later = server(kept)
  expect(later.one()).toMatchObject({ online: false, spin: 345 })
  expect(later.one().panels).toHaveLength(10)
  await vi.waitFor(() => expect(later.one().online).toBe(true))
  w.keys.clear(); w.change({ on: false })
  await vi.waitFor(() => expect(later.one()).toMatchObject({ online: false, error: expect.stringContaining('no longer accept') }))
  w.stop(); await vi.waitFor(() => expect(later.one().error).toContain('can’t be reached'))
  expect(await later.remove({ id: later.one().id })).toEqual({ returned: false })
})

test('reads addresses and colours, and refuses nonsense', () => {
  expect([' 192.168.1.30 ', 'http://192.168.1.30/', 'panels.local:1234'].map(readHost)).toEqual(['192.168.1.30:16021', '192.168.1.30:16021', 'panels.local:1234'])
  for (const bad of ['', 'a b', '1.2.3.4/x', 'user@host', 'https://x', 5]) expect(() => readHost(bad)).toThrow()
  expect(readFrames('2 7 1 255 0 0 0 20 8 2 0 0 255 0 5 0 255 0 0 5')).toEqual(new Map([[7, ['#ff0000']], [8, ['#0000ff', '#00ff00']]]))
  for (const bad of ['', '2 7 1 255 0 0 0 20', '1 7 1 255 0 0 0 20 9', 'x', '99999999']) expect(readFrames(bad)).toBeUndefined()
})

test('neighbouring pieces share an edge, whatever their shape', () => {
  const shared = (panels: Panel[], a: number, b: number) => { const { pieces } = patternOf(panels), p = pieces.find((x) => x.id === a)!, q = pieces.find((x) => x.id === b)!; return p.points.filter((i) => q.points.some((j) => near(i, j))).length }
  expect(shared(spots('hexagons'), 1000, 1001)).toBe(2)
  expect(shared(spots('mixed'), 1, 2)).toBe(2)
  expect(shared(spots('mixed'), 1, 3)).toBe(2)
  expect(shared(spots('canvas'), 20, 21)).toBe(2)
})

test('draws what it knows, and a dot for what it doesn’t', () => {
  expect(patternOf(spots('hexagons')).pieces).toHaveLength(9) // the controller has no light
  expect(patternOf(spots('mixed')).pieces.map((p) => `${p.form}${p.points.length}`)).toEqual(['face6', 'face6', 'face3', 'face3', 'dot1'])
  const bars = patternOf(spots('lines')).pieces.filter((p) => p.form === 'bar')
  expect(bars).toHaveLength(6)
  expect(Math.hypot(bars[0].points[0][0] - bars[1].points[1][0], bars[0].points[0][1] - bars[1].points[1][1])).toBeCloseTo(154, 0)
  // One Elements hexagon is six lights that together fill it.
  const corners = [0, 1, 2, 3, 4, 5].map((n) => ({ id: n, x: Math.cos((n * Math.PI) / 3) * 100, y: Math.sin((n * Math.PI) / 3) * 100, o: 0, kind: 15 }))
  expect(patternOf(corners).pieces.map((p) => `${p.form}${p.id}`).sort()).toEqual(['part0', 'part1', 'part2', 'part3', 'part4', 'part5'])
  expect(patternOf([])).toMatchObject({ pieces: [], w: 1, h: 1 })
})

test('turns the pattern clockwise, as seen on the wall', () => {
  const two = [{ id: 1, x: 0, y: 0, o: 0, kind: 99 }, { id: 2, x: 0, y: 100, o: 0, kind: 99 }]
  const [a, b] = patternOf(two, 90).pieces.map((p) => p.points[0])
  expect(near([b[0] - a[0], b[1] - a[1]], [100, 0])).toBe(true) // the upper one moves to the right
})
