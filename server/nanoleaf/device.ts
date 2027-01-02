import { kelvinToRgb } from '../../src/entities'
import type { Look, Panel, PanelAction, Scene } from '../../src/panels'

/** A message that can be shown as it is. */
export class PanelProblem extends Error { constructor(readonly code: number, message: string) { super(message) } }

const PORT = 16021, TIMEOUT = 6000, SCENE_COLOURS = 12, PANELS_MAX = 1000
const AWAY = 'The panels can’t be reached. Check that they have power and are on your network.'
const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or)
const hex = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`

/** Turns what people type ("192.168.1.30") into a host and port. */
export function readHost(input: unknown): string {
  const text = typeof input === 'string' ? input.trim().replace(/^http:\/\//i, '') : ''
  if (!text) throw new PanelProblem(400, 'Enter the IP address of your panels.')
  let url: URL | undefined
  try { url = new URL(`http://${text}`) } catch { /* answered below */ }
  if (!url || url.pathname !== '/' || url.search || url.hash || url.username || url.password || !/^[\w.:-]+(\/)?$/.test(text)) throw new PanelProblem(400, 'That address doesn’t look right. Try something like 192.168.1.30.')
  return `${url.hostname}:${url.port || PORT}`
}

async function send(host: string, method: string, path: string, body?: unknown): Promise<any> {
  let res: Response, text: string
  try {
    res = await fetch(`http://${host}/api/v1/${path}`, { method, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT), ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) })
    text = await res.text()
  } catch { throw new PanelProblem(502, AWAY) }
  if (res.status === 401) throw new PanelProblem(410, 'The panels no longer accept Aura’s key. Add them again in Setup.')
  if (res.status === 403) throw new PanelProblem(403, 'The panels aren’t ready to pair. Hold the power button for 5 to 7 seconds until the lights blink, then press Pair within 30 seconds.')
  if (!res.ok) throw new PanelProblem(502, 'The panels didn’t accept that.')
  try { return text ? JSON.parse(text) : {} } catch { throw new PanelProblem(502, 'The answer from that address can’t be read. Check that it belongs to your Nanoleaf panels.') }
}

/** Asks the panels for a key. They only keep a few, and a new one can push out the oldest, so never ask without need. */
export async function askKey(host: string): Promise<string> {
  const { auth_token: key } = await send(host, 'POST', 'new')
  if (typeof key !== 'string' || !/^[\w-]{8,128}$/.test(key)) throw new PanelProblem(502, 'The panels didn’t give Aura a key. Check that the address belongs to your Nanoleaf panels.')
  return key
}
/** Gives back Aura's own key. Other apps have their own, and keep working. */
export const dropKey = (host: string, key: string) => send(host, 'DELETE', key)

const hsb = (h: number, s: number, b: number) => { const f = (n: number) => { const k = (n + h / 60) % 6; return 255 * (b / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1))) }; return hex([f(5), f(3), f(1)]) }

/** Reads "how many panels, then for each: its number, how many steps, and red green blue white time per step". */
export function readFrames(text: unknown): Map<number, string[]> | undefined {
  if (typeof text !== 'string') return
  const v = text.trim().split(/\s+/).map(Number), out = new Map<number, string[]>()
  let at = 1
  if (!(v[0] >= 1 && v[0] <= PANELS_MAX) || v.some((n) => !Number.isFinite(n))) return
  for (let n = 0; n < v[0]; n++) {
    const id = v[at], steps = v[at + 1], colours: string[] = []
    at += 2
    if (!(steps >= 1) || at + steps * 5 > v.length) return
    for (let s = 0; s < steps; s++, at += 5) colours.push(hex(v.slice(at, at + 3)))
    out.set(id, colours)
  }
  return at === v.length ? out : undefined
}

function readScene(d: any): { scene: Scene; look: Look } | undefined {
  if (typeof d?.animName !== 'string') return
  const frames = readFrames(d.animData), fixed = d.animType === 'static' || d.animType === 'solid'
  const palette = (Array.isArray(d.palette) ? d.palette : []).map((c: any) => hsb(num(c?.hue), num(c?.saturation), num(c?.brightness, 100)))
  const colours = [...new Set<string>(palette.length ? palette : [...(frames?.values() ?? [])].flat())].slice(0, SCENE_COLOURS)
  const look: Look = fixed && frames ? { kind: 'fixed', colours: Object.fromEntries([...frames].map(([id, c]) => [id, c[0]])) } : !colours.length ? { kind: 'unknown' } : fixed ? { kind: 'solid', colour: colours[0] } : { kind: 'moving', colours }
  return { scene: { name: d.animName, colours, moves: !fixed }, look }
}

export interface Reading { model: string; name: string; serial: string; on: boolean; brightness: number; scene: string; scenes: Scene[]; look: Look; panels: Panel[]; turned: number }

/** Keeps up with one set of panels until it is closed. */
export class Device {
  now?: Reading
  online = false
  error = ''
  private closed = false
  private chain: Promise<unknown> = Promise.resolve()
  private listening?: AbortController
  private wake?: () => void
  private soon?: NodeJS.Timeout
  private fresh = false

  constructor(readonly host: string, readonly key: string, private changed: () => void, private pause = 15_000) {}

  /** One request at a time. The panels are small computers, and an older answer must never land after a newer one. */
  private next<T>(job: () => Promise<T>): Promise<T> { const run = this.chain.then(job, job); this.chain = run.catch(() => {}); return run }
  private ask(method: string, path: string, body?: unknown) { return send(this.host, method, `${this.key}/${path}`, body) }

  /** Reads everything once. Scenes are only asked for again when they may have changed. */
  read(fresh = true): Promise<void> {
    return this.next(async () => {
      try {
        const d = await this.ask('GET', ''), list = d?.effects?.effectsList, spots = d?.panelLayout?.layout?.positionData
        if (!d?.state || !Array.isArray(spots)) throw new PanelProblem(502, 'There are no Nanoleaf wall panels at that address.')
        const names: string[] = (Array.isArray(list) ? list : []).filter((n: unknown) => typeof n === 'string'), chosen = typeof d.effects?.select === 'string' ? d.effects.select : '', was = this.now
        const known = names.includes(chosen), { state } = d
        let scenes = was?.scenes ?? [], look = was?.look ?? { kind: 'unknown' } as Look
        if (!was || names.join('\n') !== scenes.map((s) => s.name).join('\n')) {
          const all = await this.ask('PUT', 'effects', { write: { command: 'requestAll' } }).catch(() => null), read = new Map<string, Scene>()
          for (const a of Array.isArray(all?.animations) ? all.animations : []) { const s = readScene(a); if (s) read.set(s.scene.name, s.scene) }
          scenes = names.map((name) => read.get(name) ?? { name, colours: [], moves: false })
        }
        if (fresh || !was || was.scene !== (known ? chosen : '')) {
          if (known || chosen === '*Static*' || chosen === '*Dynamic*') {
            const one = readScene(await this.ask('PUT', 'effects', { write: { command: 'request', animName: chosen } }).catch(() => null))
            look = one?.look ?? { kind: 'unknown' }
            if (known && one) scenes = scenes.map((s) => (s.name === chosen ? { ...one.scene, name: chosen } : s))
          } else look = { kind: 'unknown' }
        }
        if (chosen === '*Solid*') look = { kind: 'solid', colour: state.colorMode === 'ct' ? hex(kelvinToRgb(num(state.ct?.value, 4000))) : hsb(num(state.hue?.value), num(state.sat?.value), 100) }
        this.now = {
          model: String(d.model ?? ''), name: String(d.name ?? ''), serial: String(d.serialNo ?? ''),
          on: !!state.on?.value, brightness: Math.round(num(state.brightness?.value, 100)), scene: known ? chosen : '', scenes, look,
          panels: spots.slice(0, PANELS_MAX).map((p: any) => ({ id: num(p?.panelId), x: num(p?.x), y: num(p?.y), o: num(p?.o), kind: num(p?.shapeType, -1) })),
          turned: num(d.panelLayout.globalOrientation?.value),
        }
        this.online = true; this.error = ''
      } catch (e) {
        this.online = false; this.error = e instanceof PanelProblem ? e.message : 'Something went wrong reading the panels.'
        if (!(e instanceof PanelProblem)) console.error(e)
        throw e
      } finally { if (!this.closed) this.changed() }
    })
  }

  async act(a: PanelAction) {
    await this.next(async () => {
      if (a.do === 'power') await this.ask('PUT', 'state', { on: { value: a.on } })
      else if (a.do === 'brightness') await this.ask('PUT', 'state', { brightness: { value: a.pct } })
      else await this.ask('PUT', 'effects', { select: a.name })
    })
    this.later(a.do === 'scene')
  }

  /** A burst of changes, such as a slider being dragged in another app, is read once. */
  private later(fresh: boolean) {
    this.fresh ||= fresh
    this.soon ??= setTimeout(() => { const f = this.fresh; this.soon = undefined; this.fresh = false; if (!this.closed) this.read(f).catch(() => {}) }, 250).unref()
  }

  /** Follows the panels, so changes made in other apps show up here. */
  async follow() {
    // Notices panels that vanished without closing the connection.
    const check = setInterval(() => { if (this.listening) this.read(false).catch(() => this.listening?.abort()) }, 60_000).unref()
    while (!this.closed) {
      const began = Date.now()
      if (await this.read().then(() => true, () => false) && !this.closed) await this.listen()
      if (this.closed) break
      await new Promise<void>((done) => { this.wake = done; setTimeout(done, this.online && Date.now() - began > this.pause ? 1000 : this.pause).unref() })
    }
    clearInterval(check)
  }
  private async listen() {
    const stop = this.listening = new AbortController()
    try {
      const res = await fetch(`http://${this.host}/api/v1/${this.key}/events?id=1,2,3`, { signal: stop.signal, redirect: 'error', headers: { accept: 'text/event-stream' } })
      if (!res.ok) { await res.body?.cancel(); return }
      const text = new TextDecoder()
      // 3 is about scenes. What exactly changed doesn't matter, because everything is read again.
      for await (const part of res.body ?? []) this.later(/id:\s*3/.test(text.decode(part, { stream: true })))
    } catch { /* the loop above connects again */ } finally { this.listening = undefined }
  }

  close() { this.closed = true; clearTimeout(this.soon); this.listening?.abort(); this.wake?.() }
}
