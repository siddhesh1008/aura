import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { edited, LIST_MAX, readDay, readEdit } from '../src/day'
import type { Forecast } from '../src/forecast'
import { entitiesOf, hasUnknown, readHome, type Home } from '../src/home'
import { allows, isEntityId, type Action, type Entity, type Status } from '../src/protocol'
import { isWeather, mainWeather } from '../src/weather'
import { CalendarProblem, createCalendars } from './calendars'
import { HaLink, redeem, revoke, type Login } from './ha'
import { toService } from './services'
import { normalizeUrl } from './url'

const BODY_MAX = 5_000_000
class Problem extends Error { constructor(readonly code: number, message: string) { super(message) } }

export function createApi(env: Record<string, string | undefined>) {
  const dir = env.DATA_DIR || 'data', homeFile = join(dir, 'home.json'), loginFile = join(dir, 'connection.json'), dayFile = join(dir, 'day.json'), calendarFile = join(dir, 'calendars.json')
  mkdirSync(dir, { recursive: true })
  const load = (file: string): unknown => {
    let text: string
    try { text = readFileSync(file, 'utf8') } catch (e: any) { if (e.code === 'ENOENT') return; throw e }
    // Stop here on a damaged file. Carrying on would replace it with an empty home at the next save.
    try { return JSON.parse(text) } catch { throw new Error(`${file} is damaged. Repair it or move it away, then start Aura again.`) }
  }
  /** Written beside the old file first, so a power cut never leaves half a file. */
  const save = (file: string, data: unknown) => { writeFileSync(`${file}.new`, JSON.stringify(data), { mode: 0o600 }); renameSync(`${file}.new`, file) }

  if (!env.HA_URL !== !env.HA_TOKEN) throw new Error('Set both HA_URL and HA_TOKEN, or neither to connect in the browser.')
  const managed = !!env.HA_URL
  let home: Home = readHome(load(homeFile)) ?? { rooms: [], daylight: 'auto' }
  let used = entitiesOf(home)
  /** The number grows with every change, so a browser can tell which of two answers is newer. */
  let day = { rev: 0, ...readDay(load(dayFile)) }
  let link: HaLink | undefined
  const pending = new Map<string, { url: string; clientId: string; timer: NodeJS.Timeout }>()

  // --- live updates ----------------------------------------------------------
  const viewers = new Set<ServerResponse>()
  const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
  const tell = (name: string, data: unknown) => { const text = event(name, data); for (const v of viewers) v.write(text) }
  const status = (): Status => ({ configured: !!link, managed, ...(link?.status ?? { online: false, url: '', lastSeen: null, error: '' }) })
  /** Browsers only get what is placed in a room, plus the sun and the weather. */
  const wanted = (id: string) => used.has(id) || id === 'sun.sun' || (!!id && id === forecast.id)
  const all = () => ({ all: true, gone: [], changed: [...(link?.entities.values() ?? [])].filter((e) => wanted(e.id)) })
  const pulse = setInterval(() => { for (const v of viewers) v.write(': still here\n\n') }, 25_000).unref()

  const calendars = createCalendars(load(calendarFile), (data) => save(calendarFile, data), () => tell('calendars', calendars.view()))

  // --- weather ---------------------------------------------------------------
  let forecast: Forecast = { id: '', days: [] }
  /** Set while Home Assistant is sending the forecast, or is being asked to. */
  let following: { stop?: () => void } | undefined
  /** The weather of the rooms, or else the home's main one. */
  const weatherNow = () => {
    const ids = [...(link?.entities.keys() ?? [])].filter(isWeather).sort()
    return ids.find((id) => used.has(id)) || mainWeather(ids) || ids[0] || ''
  }
  const followWeather = () => {
    const id = weatherNow()
    if (id !== forecast.id) { following?.stop?.(); following = undefined; forecast = { id, days: [] }; tell('forecast', forecast) }
    if (!id || following || !link?.online) return
    const mine: { stop?: () => void } = {}
    following = mine
    link.forecast(id, (days) => { if (following === mine) { forecast = { id, days }; tell('forecast', forecast) } })
      .then((stop) => { if (following === mine) mine.stop = stop; else stop() })
      // Not every weather service has a forecast. The next change of the weather tries again.
      .catch(() => { if (following === mine) following = undefined })
  }

  const connect = (login: Login) => {
    link?.close(); following = undefined
    link = new HaLink(login, () => tell('status', status()), (changed: Entity[], gone, every) => {
      // A new connection knows nothing of what the last one followed.
      if (every) { following = undefined; followWeather(); return tell('states', all()) }
      if ([...changed.map((e) => e.id), ...gone].some(isWeather)) followWeather()
      const data = { all: false, changed: changed.filter((e) => wanted(e.id)), gone: gone.filter(wanted) }
      if (data.changed.length || data.gone.length) tell('states', data)
    })
    tell('status', status()); tell('states', all())
  }
  const saved = managed ? { url: normalizeUrl(env.HA_URL!), token: env.HA_TOKEN } : (load(loginFile) as Login | undefined)
  if (saved) connect(saved)

  // --- requests --------------------------------------------------------------
  const digest = (s: string) => createHash('sha256').update(s).digest()
  const password = env.AURA_PASSWORD ? digest(env.AURA_PASSWORD) : undefined
  const signedIn = (req: IncomingMessage) => {
    if (!password) return true
    const [kind, value = ''] = (req.headers.authorization ?? '').split(' ')
    return kind === 'Basic' && timingSafeEqual(digest(Buffer.from(value, 'base64').toString().replace(/^[^:]*:/, '')), password)
  }
  /** Other websites open in the same browser must not be able to switch things. */
  const ownPage = (req: IncomingMessage) => { try { return new URL(req.headers.origin ?? '').host === req.headers.host } catch { return false } }

  const body = async (req: IncomingMessage) => {
    const parts: Buffer[] = []
    let size = 0
    for await (const part of req) { size += part.length; if (size > BODY_MAX) throw new Problem(413, 'That is too big to save.'); parts.push(part) }
    try { return JSON.parse(Buffer.concat(parts).toString()) } catch { throw new Problem(400, 'That request can’t be read.') }
  }

  const routes: Record<string, (req: IncomingMessage, res: ServerResponse, url: URL) => unknown> = {
    'GET /api/live': (req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      res.write(event('home', home) + event('day', day) + event('calendars', calendars.view()) + event('forecast', forecast) + event('states', all()) + event('status', status()))
      viewers.add(res)
      req.on('close', () => viewers.delete(res))
      return res
    },
    'GET /api/entities': () => [...(link?.entities.values() ?? [])].map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    'PUT /api/home': async (req) => {
      const sent = await body(req), next = readHome(sent)
      if (!next) throw new Problem(400, 'These rooms can’t be read.')
      // The page can be newer than the server right after an update. Never drop furniture without a word.
      if (hasUnknown(sent)) throw new Problem(409, 'Not saved. Aura’s server doesn’t know some of this furniture yet. Restart Aura, reload this page and try again.')
      save(homeFile, next)
      home = next; used = entitiesOf(home)
      followWeather()
      tell('home', home); tell('states', all())
      return home
    },
    'POST /api/day': async (req) => {
      const edit = readEdit(await body(req))
      if (!edit) throw new Problem(400, 'That can’t be saved. It may be empty or too long.')
      const { rev, ...now } = day, next = edited(now, edit)
      if (next[edit.list].length > LIST_MAX) throw new Problem(409, 'This list is full. Remove something first.')
      save(dayFile, next)
      day = { rev: rev + 1, ...next }
      tell('day', day)
      return day
    },
    'GET /api/events': (_req, _res, { searchParams }) => calendars.events(searchParams.get('from') ?? '', searchParams.get('to') ?? ''),
    'POST /api/calendars': async (req) => { await calendars.add(await body(req)); return {} },
    'POST /api/calendars/change': async (req) => { calendars.change(await body(req)); return {} },
    'POST /api/calendars/remove': async (req) => { calendars.remove(await body(req)); return {} },
    'POST /api/calendars/refresh': async () => { await calendars.refresh(); return {} },
    'POST /api/act': async (req) => {
      const { entity: id, action } = await body(req) as { entity: string; action: Action }
      const entity = typeof id === 'string' && isEntityId(id) && used.has(id) ? link?.entities.get(id) : undefined
      if (!entity) throw new Problem(404, 'That device isn’t on the dashboard, or Home Assistant doesn’t have it.')
      if (!action || !allows(entity, action)) throw new Problem(403, 'Aura only shows the state of this device.')
      let service
      try { service = toService(id, action) } catch (e: any) { throw new Problem(400, e.message) }
      try { await link!.call(service) } catch (e: any) { throw new Problem(502, e.message) }
      return {}
    },
    'POST /api/connect': async (req) => {
      if (managed) throw new Problem(409, 'The connection is set in the container’s settings.')
      let url: string
      try { url = normalizeUrl((await body(req)).url) } catch (e: any) { throw new Problem(400, e.message) }
      const found = await fetch(`${url}/auth/providers`, { signal: AbortSignal.timeout(8000), redirect: 'error' }).then(async (r) => { const d = r.ok ? await r.json() as any : null; return Array.isArray(d?.providers ?? d) }).catch(() => false)
      if (!found) throw new Problem(502, `Aura can’t find Home Assistant at ${url}. Check that it’s running. If the address ends in .local, try its IP address instead.`)
      const clientId = `${req.headers.origin}/`, state = randomUUID()
      pending.set(state, { url, clientId, timer: setTimeout(() => pending.delete(state), 600_000).unref() })
      return { to: `${url}/auth/authorize?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: `${clientId}api/connected`, state })}` }
    },
    'GET /api/connected': async (_req, res, { searchParams }) => {
      const state = searchParams.get('state') ?? '', code = searchParams.get('code'), started = pending.get(state)
      let result = 'connected'
      try {
        // Only finish a sign-in that was started here, so a crafted link can't swap in another server.
        if (!started || !code) throw new Error()
        clearTimeout(started.timer); pending.delete(state)
        const login = await redeem(started.url, started.clientId, code), old = link?.login
        save(loginFile, login)
        connect(login)
        if (old) void revoke(old)
      } catch { result = 'failed' }
      return res.writeHead(302, { location: `/#/home/setup?${result}` }).end()
    },
    'POST /api/disconnect': async () => {
      if (managed) throw new Problem(409, 'The connection is set in the container’s settings.')
      const old = link?.login
      link?.close(); link = undefined; following = undefined; followWeather()
      rmSync(loginFile, { force: true })
      tell('status', status()); tell('states', all())
      if (old) await revoke(old)
      return {}
    },
  }

  const known = (e: unknown): e is Problem | CalendarProblem => e instanceof Problem || e instanceof CalendarProblem
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const send = (code: number, data: unknown) => { if (!res.headersSent) res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)) }
    try {
      const url = new URL(req.url ?? '/', 'http://aura')
      if (url.pathname === '/api/health') return send(200, { ok: true })
      const route = routes[`${req.method} ${url.pathname}`]
      if (!signedIn(req)) { res.setHeader('www-authenticate', 'Basic realm="Aura"'); throw new Problem(401, 'Enter the Aura password.') }
      if (!route) throw new Problem(404, 'Not found.')
      if (req.method !== 'GET' && !ownPage(req)) throw new Problem(403, 'This request came from another site.')
      const data = await route(req, res, url)
      if (data !== res) send(200, data)
    } catch (e) {
      if (!known(e)) console.error(e)
      send(known(e) ? e.code : 500, { error: known(e) ? e.message : 'Something went wrong in Aura. Its log has the details.' })
    }
  }
  /** Lets go of everything, so a newer copy can take over. Open pages connect again by themselves. */
  const close = () => { clearInterval(pulse); calendars.close(); link?.close(); for (const v of viewers) v.end(); viewers.clear() }
  return Object.assign(handle, { signedIn, close })
}
