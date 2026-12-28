import { readForecast, type Day } from '../src/forecast'
import { ATTRS, type Entity, type Status } from '../src/protocol'
import type { Service } from './services'

/** How Aura signs in: a long-lived token from the settings, or the sign-in made in the browser. */
export interface Login { url: string; token?: string; refreshToken?: string; clientId?: string }

const TIMEOUT = 10_000, SIGN_IN_AGAIN = 'Home Assistant no longer accepts Aura’s sign-in. Connect it again in Setup.'
class Refused extends Error {}

export function toEntity(raw: any): Entity {
  const from = raw.attributes ?? {}, attrs: Entity['attrs'] = {}
  for (const key of ATTRS) if (from[key] !== undefined && from[key] !== null) attrs[key] = from[key]
  return { id: raw.entity_id, name: String(from.friendly_name ?? raw.entity_id), state: String(raw.state), attrs }
}

const post = (url: string, form: Record<string, string>) => fetch(url, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })

/** Swaps the code from Home Assistant's sign-in page for a token that lasts. */
export async function redeem(url: string, clientId: string, code: string): Promise<Login> {
  const res = await post(`${url}/auth/token`, { grant_type: 'authorization_code', code, client_id: clientId })
  if (!res.ok) throw new Error('Home Assistant didn’t accept the sign-in. Please try again.')
  const { refresh_token } = await res.json() as { refresh_token: string }
  return { url, clientId, refreshToken: refresh_token }
}
export const revoke = async ({ url, refreshToken }: Login) => { if (refreshToken) await post(`${url}/auth/revoke`, { token: refreshToken }).catch(() => {}) }

/** Keeps one connection to Home Assistant open and remembers the last known state of everything. */
export class HaLink {
  readonly entities = new Map<string, Entity>()
  online = false
  error = ''
  lastSeen: number | null = null
  private socket?: WebSocket
  private nextId = 1
  private waiting = new Map<number, { resolve(v: any): void; reject(e: Error): void; timer: NodeJS.Timeout }>()
  private feeds = new Map<number, (event: any) => void>()
  private retry?: NodeJS.Timeout
  private beat?: NodeJS.Timeout
  private tries = 0
  private closed = false

  constructor(readonly login: Login, private onStatus: () => void, private onChange: (changed: Entity[], gone: string[], all: boolean) => void) { void this.open() }

  get status(): Omit<Status, 'configured' | 'managed'> { return { online: this.online, url: this.login.url, lastSeen: this.online ? Date.now() : this.lastSeen, error: this.error } }

  close() {
    this.closed = true
    clearTimeout(this.retry)
    this.drop()
  }

  call({ domain, service, data }: Service) {
    if (!this.online) return Promise.reject(new Error('Home Assistant can’t be reached right now.'))
    return this.send({ type: 'call_service', domain, service, service_data: data })
  }

  /** Follows the daily forecast of a weather entity. The answer stops it. */
  async forecast(id: string, use: (days: Day[]) => void): Promise<() => void> {
    const follow = (kind: string) => this.send({ type: 'weather/subscribe_forecast', forecast_type: kind, entity_id: id }, (e) => use(readForecast(e.forecast)))
    // Some services only forecast half days.
    const feed = await follow('daily').catch(() => follow('twice_daily'))
    return () => { if (this.feeds.delete(feed.id)) this.send({ type: 'unsubscribe_events', subscription: feed.id }).catch(() => {}) }
  }

  private async token() {
    const { url, token, refreshToken, clientId } = this.login
    if (token) return token
    const res = await post(`${url}/auth/token`, { grant_type: 'refresh_token', refresh_token: refreshToken!, client_id: clientId! })
    if (res.status === 400 || res.status === 403) throw new Refused()
    if (!res.ok) throw new Error()
    return (await res.json() as { access_token: string }).access_token
  }

  private async open() {
    try {
      const token = await this.token()
      if (this.closed) return
      const socket = this.socket = new WebSocket(`${this.login.url.replace(/^http/, 'ws')}/api/websocket`)
      const slow = setTimeout(() => this.lost(socket), TIMEOUT)
      socket.onclose = socket.onerror = () => { clearTimeout(slow); this.lost(socket) }
      socket.onmessage = ({ data }) => {
        if (socket !== this.socket) return
        let messages: any
        try { messages = JSON.parse(String(data)) } catch { return }
        for (const m of [messages].flat()) {
          if (m.type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: token }))
          else if (m.type === 'auth_invalid') { clearTimeout(slow); this.refuse() }
          else if (m.type === 'auth_ok') { clearTimeout(slow); this.start().catch(() => this.lost(socket)) }
          else this.receive(m)
        }
      }
    } catch (e) { if (e instanceof Refused) this.refuse(); else this.again() }
  }

  private async start() {
    const socket = this.socket!
    await this.send({ type: 'subscribe_events', event_type: 'state_changed' })
    const states: any[] = await this.send({ type: 'get_states' })
    this.entities.clear()
    for (const raw of states) this.entities.set(raw.entity_id, toEntity(raw))
    this.online = true; this.error = ''; this.tries = 0
    this.onChange([...this.entities.values()], [], true)
    this.onStatus()
    // A connection can die without closing, for example when the server loses power.
    this.beat = setInterval(() => this.send({ type: 'ping' }).catch(() => this.lost(socket)), 25_000)
  }

  private receive(m: any) {
    const wait = this.waiting.get(m.id)
    if (wait && (m.type === 'result' || m.type === 'pong')) {
      this.waiting.delete(m.id); clearTimeout(wait.timer)
      if (m.success === false) wait.reject(new Error(m.error?.message || 'Home Assistant refused that.')); else wait.resolve(m.result)
    } else if (m.type === 'event' && this.feeds.has(m.id)) this.feeds.get(m.id)!(m.event ?? {})
    else if (m.type === 'event' && m.event?.event_type === 'state_changed') {
      const { entity_id: id, new_state: next } = m.event.data
      if (next) { const e = toEntity(next); this.entities.set(id, e); if (this.online) this.onChange([e], [], false) }
      else { this.entities.delete(id); if (this.online) this.onChange([], [id], false) }
    }
  }

  /** With `feed`, what Home Assistant keeps sending goes there, and the answer has the number to stop it with. */
  private send(message: object, feed?: (event: any) => void): Promise<any> {
    const id = this.nextId++
    if (feed) this.feeds.set(id, feed)
    return this.request(id, message).then((result) => (feed ? { id } : result), (e) => { this.feeds.delete(id); throw e })
  }
  private request(id: number, message: object): Promise<any> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error('Home Assistant took too long to answer.')) }, TIMEOUT)
      this.waiting.set(id, { resolve, reject, timer })
      try { this.socket!.send(JSON.stringify({ id, ...message })) } catch { clearTimeout(timer); this.waiting.delete(id); reject(new Error('Home Assistant can’t be reached right now.')) }
    })
  }

  private drop() {
    clearInterval(this.beat)
    const socket = this.socket
    this.socket = undefined
    if (socket) { socket.onclose = socket.onerror = socket.onmessage = null; socket.close() }
    for (const { reject, timer } of this.waiting.values()) { clearTimeout(timer); reject(new Error('The connection to Home Assistant was lost.')) }
    this.waiting.clear(); this.feeds.clear()
    if (this.online) this.lastSeen = Date.now()
    this.online = false
  }
  private lost(socket: WebSocket) { if (socket === this.socket) { this.drop(); this.again() } }
  private again() {
    if (this.closed) return
    this.error = `Can’t reach Home Assistant at ${this.login.url}.`
    this.onStatus()
    clearTimeout(this.retry)
    this.retry = setTimeout(() => void this.open(), Math.min(30_000, 2000 * 2 ** this.tries++))
  }
  /** Doesn't try again: Home Assistant can ban an address after repeated failed sign-ins. */
  private refuse() { this.drop(); this.error = SIGN_IN_AGAIN; this.onStatus() }
}
