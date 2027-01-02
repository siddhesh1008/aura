import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/** Pretend Nanoleaf panels, for the tests only. */
type Spot = { panelId: number; x: number; y: number; o: number; shapeType: number }
const hexAt = (id: number, q: number, r: number): Spot => ({ panelId: id, x: Math.round(q * 100.5), y: Math.round(q * 58 + r * 116), o: 0, shapeType: 7 })
const tri = (id: number, x: number, y: number, o: number, shapeType: number): Spot => ({ panelId: id, x, y, o, shapeType })
export const LAYOUTS: Record<string, { model: string; spots: Spot[] }> = {
  hexagons: { model: 'NL42', spots: [[0, 0], [1, 0], [2, 0], [2, -1], [3, -1], [3, -2], [4, -2], [1, 1], [0, 1]].map(([q, r], n) => hexAt(1000 + n, q, r)).concat({ panelId: 0, x: -58, y: 33, o: 0, shapeType: 12 }) },
  // A hexagon with a mini triangle on top, a large triangle standing alone, and a product nobody knows yet.
  mixed: { model: 'NL42', spots: [hexAt(1, 0, 0), hexAt(2, 1, 0), tri(3, 0, 77, 0, 9), tri(4, 300, 60, 60, 8), tri(5, 420, 60, 0, 99)] },
  canvas: { model: 'NL29', spots: [[0, 0], [100, 0], [200, 0], [200, 100], [100, -100]].map(([x, y], n) => ({ panelId: 20 + n, x, y, o: 0, shapeType: n ? 2 : 3 })) },
  lines: { model: 'NL59', spots: [0, 60, 120].flatMap((a, n) => { const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180), at = (d: number) => ({ x: Math.round(c * d), y: Math.round(s * d) }); return [{ panelId: 40 + n * 2, ...at(50), o: a, shapeType: 18 }, { panelId: 41 + n * 2, ...at(127), o: a, shapeType: 18 }] }).concat({ panelId: 60, x: 0, y: 0, o: 0, shapeType: 16 }) },
}

export async function fakePanels({ layout = 'hexagons', port = 0, serial = 'S1', turned = 0, host = '127.0.0.1' } = {}) {
  const { model, spots } = LAYOUTS[layout], keys = new Set(['apple-and-others']), asked: { method: string; path: string; body: any }[] = [], listeners = new Set<ServerResponse>()
  const state = { on: true, brightness: 60, hue: 120, sat: 100, ct: 2700, colorMode: 'effect', select: 'Sunset' }
  let ready = false, made = 0
  const palette = [[14, 90, 100], [330, 80, 100], [270, 75, 90], [40, 85, 100]].map(([hue, saturation, brightness]) => ({ hue, saturation, brightness }))
  const wall = ['255 90 30', '40 120 255', '60 220 140'], frames = `${spots.length} ${spots.map((s, n) => `${s.panelId} 1 ${wall[n % 3]} 0 20`).join(' ')}`
  const scenes = new Map<string, any>([
    ['Sunset', { animName: 'Sunset', animType: 'plugin', palette }],
    ['Three colours', { animName: 'Three colours', animType: 'static', animData: frames, palette: [] }],
    ['Deep sea', { animName: 'Deep sea', animType: 'plugin', palette: [[190, 90, 90], [220, 95, 100], [170, 80, 80]].map(([hue, saturation, brightness]) => ({ hue, saturation, brightness })) }],
  ])
  const info = () => ({
    name: `Shapes ${serial}`, serialNo: serial, model, firmwareVersion: '12.0.0',
    state: { on: { value: state.on }, brightness: { value: state.brightness, max: 100, min: 0 }, hue: { value: state.hue }, sat: { value: state.sat }, ct: { value: state.ct }, colorMode: state.colorMode },
    effects: { select: state.select, effectsList: [...scenes.keys()] },
    panelLayout: { layout: { numPanels: spots.length, sideLength: 0, positionData: spots }, globalOrientation: { value: turned, max: 360, min: 0 } },
  })
  const tell = (id: number) => { for (const l of listeners) l.write(`id: ${id}\ndata: {"events":[]}\n\n`) }
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c
    const body = raw ? JSON.parse(raw) : undefined, [, , , key, ...rest] = req.url!.split('?')[0].split('/'), path = rest.join('/')
    asked.push({ method: req.method!, path: key === 'new' ? 'new' : path, body })
    const end = (code: number, data?: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(data ? JSON.stringify(data) : undefined)
    if (key === 'new') { if (!ready) return end(403); const k = `test-key-${serial}-${++made}`; keys.add(k); return end(200, { auth_token: k }) }
    if (!keys.has(key)) return end(401)
    if (req.method === 'DELETE') { keys.delete(key); return end(204) }
    if (path === 'events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.flushHeaders(); listeners.add(res); res.on('close', () => listeners.delete(res)); return }
    if (req.method === 'GET') return end(200, info())
    if (path === 'state') { if (body.on) state.on = body.on.value; if (body.brightness) state.brightness = body.brightness.value; end(204); return tell(1) }
    if (path === 'effects' && body.select) { if (!scenes.has(body.select)) return end(404); state.select = body.select; state.on = true; end(204); return tell(3) }
    if (body?.write?.command === 'requestAll') return end(200, { animations: [...scenes.values()] })
    if (body?.write?.command === 'request') { const s = scenes.get(body.write.animName); return s ? end(200, s) : end(404) }
    end(400)
  })
  await new Promise<void>((r) => server.listen(port, host, r))
  return {
    host: `127.0.0.1:${(server.address() as AddressInfo).port}`, keys, asked, scenes,
    button: () => { ready = true },
    /** A change made in another app. */
    change: (next: Partial<typeof state>) => { Object.assign(state, next); tell(next.select ? 3 : 1) },
    stop: () => { server.closeAllConnections(); server.close() },
  }
}
