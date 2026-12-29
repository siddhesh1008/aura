import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { WebSocketServer } from 'ws'
import { testHome } from '../src/fixture'
import { createApi } from './api'
import { toService } from './services'

const open: (() => void)[] = []
afterEach(() => { open.splice(0).forEach((f) => f()) })
const listen = async (server: Server, port = 0) => { await new Promise<void>((r) => server.listen(port, '127.0.0.1', r)); open.push(() => { server.closeAllConnections(); server.close() }); return `http://127.0.0.1:${(server.address() as AddressInfo).port}` }

const LAMP = 'light.bedroom_table_lamp'
/** Speaks enough of Home Assistant's protocol to test against. */
async function fakeHa({ port = 0, refuse = false } = {}) {
  const calls: any[] = [], tokens: string[] = []
  const state = (id: string, s: string, attributes = {}) => ({ entity_id: id, state: s, attributes: { friendly_name: id, ...attributes } })
  const http = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c
    const form = new URLSearchParams(body)
    res.setHeader('content-type', 'application/json')
    if (req.url === '/auth/providers') return res.end('{"providers":[]}')
    if (req.url === '/auth/token' && form.get('grant_type') === 'authorization_code' && form.get('code') === 'good') return res.end('{"access_token":"a","refresh_token":"secret-refresh"}')
    if (req.url === '/auth/token' && form.get('refresh_token') === 'secret-refresh') return res.end('{"access_token":"fresh"}')
    res.writeHead(400).end('{}')
  })
  const wss = new WebSocketServer({ server: http, path: '/api/websocket' })
  let sub = 0
  wss.on('connection', (ws) => {
    ws.send('{"type":"auth_required"}')
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw)), ok = (result: unknown = null) => ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result }))
      if (m.type === 'auth') { tokens.push(m.access_token); return ws.send(refuse ? '{"type":"auth_invalid"}' : '{"type":"auth_ok"}') }
      if (m.type === 'subscribe_events') { sub = m.id; return ok() }
      if (m.type === 'get_states') return ok([state(LAMP, 'off', { secret: 'x' }), state('light.not_placed', 'on'), state('binary_sensor.home_office_door', 'off'), state('sun.sun', 'above_horizon', { elevation: 20 })])
      if (m.type === 'call_service') { calls.push(m); ok(); ws.send(JSON.stringify({ id: sub, type: 'event', event: { event_type: 'state_changed', data: { entity_id: LAMP, new_state: state(LAMP, 'on') } } })) }
    })
  })
  const url = await listen(http, port)
  const stop = () => { wss.clients.forEach((c) => c.terminate()); http.closeAllConnections(); http.close() }
  open.push(stop)
  return { url, calls, tokens, stop }
}

async function aura(env: Record<string, string> = {}) {
  const dir = env.DATA_DIR ?? mkdtempSync(join(tmpdir(), 'aura-'))
  const url = await listen(createServer(createApi({ DATA_DIR: dir, ...env })))
  const ask = (method: string, path: string, data?: unknown, headers: Record<string, string> = { origin: url }) => fetch(`${url}/api/${path}`, { method, headers, redirect: 'manual', ...(data === undefined ? {} : { body: JSON.stringify(data) }) })
  /** Everything a browser has been told so far. */
  const watch = async () => {
    const stop = new AbortController(), res = await fetch(`${url}/api/live`, { signal: stop.signal })
    const seen = { text: '' }
    open.push(() => stop.abort())
    void (async () => { try { for await (const c of res.body!) seen.text += Buffer.from(c).toString() } catch { /* stopped */ } })()
    return seen
  }
  return { url, dir, ask, watch }
}
const online = (ask: Awaited<ReturnType<typeof aura>>['ask']) => vi.waitFor(async () => expect((await (await ask('GET', 'entities')).json() as unknown[]).length).toBeGreaterThan(0), { timeout: 8000, interval: 50 })

test('switches a placed lamp and hears back, without leaking anything else', async () => {
  const ha = await fakeHa(), { ask, watch } = await aura({ HA_URL: ha.url, HA_TOKEN: 'secret-token' })
  expect((await ask('PUT', 'home', testHome())).status).toBe(200)
  await online(ask)
  const seen = await watch()
  expect((await ask('POST', 'act', { entity: LAMP, action: { do: 'brightness', pct: 40 } })).status).toBe(200)
  expect(ha.calls[0]).toMatchObject({ domain: 'light', service: 'turn_on', service_data: { entity_id: LAMP, brightness_pct: 40 } })
  await vi.waitFor(() => expect(seen.text).toMatch(/"changed":\[\{"id":"light.bedroom_table_lamp","name":"[^"]*","state":"on"/))
  expect(seen.text).toContain('sun.sun')
  for (const hidden of ['not_placed', 'secret']) expect(seen.text).not.toContain(hidden)
})

test('refuses devices that aren’t placed, doors, bad values and other sites', async () => {
  const ha = await fakeHa(), { ask } = await aura({ HA_URL: ha.url, HA_TOKEN: 't' }), on = { do: 'power', on: true }
  await ask('PUT', 'home', testHome()); await online(ask)
  expect((await ask('POST', 'act', { entity: 'light.not_placed', action: on })).status).toBe(404)
  expect((await ask('POST', 'act', { entity: 'binary_sensor.home_office_door', action: on })).status).toBe(403)
  expect((await ask('POST', 'act', { entity: LAMP, action: { do: 'brightness', pct: 900 } })).status).toBe(400)
  expect((await ask('POST', 'act', { entity: LAMP, action: on }, { origin: 'http://evil.example' })).status).toBe(403)
  expect((await ask('POST', 'act', { entity: LAMP, action: on }, {})).status).toBe(403)
  expect(ha.calls).toEqual([])
})

test('signs in through the browser, keeps the token on the server and survives a restart', async () => {
  const ha = await fakeHa(), first = await aura()
  const { to } = await (await first.ask('POST', 'connect', { url: ha.url })).json() as { to: string }
  const query = new URL(to).searchParams
  expect(query.get('redirect_uri')).toBe(`${first.url}/api/connected`)
  expect((await first.ask('GET', 'connected?state=made-up&code=good')).headers.get('location')).toContain('failed')
  expect((await first.ask('GET', `connected?state=${query.get('state')}&code=good`)).headers.get('location')).toContain('connected')
  await online(first.ask)
  expect(ha.tokens).toEqual(['fresh'])
  expect((await first.watch()).text).not.toContain('secret')
  expect(readFileSync(join(first.dir, 'connection.json'), 'utf8')).toContain('secret-refresh')
  await online((await aura({ DATA_DIR: first.dir })).ask)
})

test('keeps the last state while Home Assistant is away, then reconnects', async () => {
  const ha = await fakeHa(), { ask, watch } = await aura({ HA_URL: ha.url, HA_TOKEN: 't' })
  await ask('PUT', 'home', testHome()); await online(ask)
  ha.stop()
  await vi.waitFor(async () => expect((await ask('POST', 'act', { entity: LAMP, action: { do: 'power', on: true } })).status).toBe(502))
  const seen = await watch()
  await vi.waitFor(() => expect(seen.text).toContain('Can’t reach Home Assistant'))
  expect(seen.text).toContain(LAMP)
  await fakeHa({ port: Number(new URL(ha.url).port) })
  await vi.waitFor(() => expect(seen.text).toContain('"online":true'), { timeout: 9000 })
}, 15_000)

test('shows the weather of the chosen town, without Home Assistant', async () => {
  const real = fetch, asked: URL[] = []
  let down = false
  vi.stubGlobal('fetch', async (to: string, init?: RequestInit) => {
    const url = new URL(to)
    if (!url.hostname.endsWith('open-meteo.com')) return real(to, init)
    asked.push(url)
    if (down) throw new Error('offline')
    if (url.hostname.startsWith('geocoding')) return Response.json({ results: [{ name: 'Paris', admin1: 'Texas', country: 'United States', latitude: 33.66, longitude: -95.55 }, { name: 'Paris', country: 'France', latitude: 48.8534, longitude: 2.3488 }] })
    return Response.json({ utc_offset_seconds: 0, current: { temperature_2m: 7, weather_code: 63 }, daily: { time: ['2026-12-28'], weather_code: [3], temperature_2m_max: [8], temperature_2m_min: [1] } })
  })
  open.push(() => vi.unstubAllGlobals())
  const first = await aura(), seen = await first.watch()
  const places = await (await first.ask('GET', 'places?q=paris,%20france&lang=en-GB')).json()
  expect(places).toEqual([{ name: 'Paris, France', lat: 48.85, lon: 2.35 }])
  expect((await first.ask('PUT', 'weather', { place: places[0] })).status).toBe(200)
  await vi.waitFor(() => expect(seen.text).toContain('"condition":"rainy","temperature":7'))
  expect(asked.at(-1)!.searchParams.get('latitude')).toBe('48.85')
  expect((await first.ask('PUT', 'weather', { place: { name: 'Nowhere' } })).status).toBe(400)
  const again = await (await aura({ DATA_DIR: first.dir })).watch()
  await vi.waitFor(() => expect(again.text).toContain('"temperature":7'))
  down = true
  expect((await first.ask('GET', 'places?q=paris')).status).toBe(502)
  await first.ask('PUT', 'weather', { place: places[0], fahrenheit: true })
  await vi.waitFor(() => expect(seen.text).toContain('can’t be reached'))
  expect(asked.at(-1)!.searchParams.get('temperature_unit')).toBe('fahrenheit')
  await first.ask('PUT', 'weather', { place: null })
  await vi.waitFor(() => expect(seen.text).toContain('{"place":null,"fahrenheit":false,"now":null,"error":""}\n\n'.trim()))
})

test('stops after a refused sign-in, so Home Assistant doesn’t ban it', async () => {
  const ha = await fakeHa({ refuse: true }), { watch } = await aura({ HA_URL: ha.url, HA_TOKEN: 'old' }), seen = await watch()
  await vi.waitFor(() => expect(seen.text).toContain('no longer accepts'))
  await new Promise((r) => setTimeout(r, 2500))
  expect(ha.tokens.length).toBe(1)
})

test('asks for the password when there is one', async () => {
  const { ask, url } = await aura({ AURA_PASSWORD: 'open sesame' }), as = (p: string) => ({ origin: url, authorization: `Basic ${Buffer.from(`me:${p}`).toString('base64')}` })
  expect((await ask('GET', 'entities')).status).toBe(401)
  expect((await ask('GET', 'entities', undefined, as('wrong'))).status).toBe(401)
  expect((await ask('GET', 'entities', undefined, as('open sesame'))).status).toBe(200)
  expect((await ask('GET', 'health')).status).toBe(200)
})

test('never overwrites a damaged home file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aura-')); writeFileSync(join(dir, 'home.json'), '{"rooms":[')
  expect(() => createApi({ DATA_DIR: dir })).toThrow('damaged')
})

test('makes safe service calls', () => {
  expect(toService('light.a', { do: 'power', on: false })).toMatchObject({ domain: 'homeassistant', service: 'turn_off' })
  expect(toService('light.a', { do: 'brightness', pct: 0 }).service).toBe('turn_off')
  expect(() => toService('climate.a', { do: 'mode', mode: 'heat; drop' })).toThrow()
  expect(() => toService('light.a', { do: 'rgb', rgb: [1, 2, 999] })).toThrow()
})

test('keeps tasks, reminders and notes, and tells every screen', async () => {
  const first = await aura(), seen = await first.watch(), task = { id: 't1', text: ' Pay rent ', done: false }
  expect((await first.ask('POST', 'day', { list: 'tasks', put: task })).status).toBe(200)
  await first.ask('POST', 'day', { list: 'tasks', put: { ...task, id: 't2', text: 'Book flights' } })
  await first.ask('POST', 'day', { list: 'tasks', put: { ...task, done: true } })
  await first.ask('POST', 'day', { list: 'reminders', put: { id: 'r1', text: 'Bins out', at: '2026-12-28T18:00' } })
  await first.ask('POST', 'day', { list: 'notes', put: { id: 'n1', text: 'Lisbon\nin March', edited: 5 } })
  await first.ask('POST', 'day', { list: 'tasks', drop: 't2' })
  await vi.waitFor(() => expect(seen.text).toContain('"rev":6'))
  const bad = [{ list: 'tasks', put: { ...task, text: ' ' } }, { list: 'reminders', put: { id: 'r2', text: 'x', at: 'soon' } }, { list: '__proto__', drop: 'x' }, { list: 'notes', put: { id: 'n2', text: 'x'.repeat(10_001), edited: 1 } }, null]
  for (const b of bad) expect((await first.ask('POST', 'day', b)).status).toBe(400)
  expect((await first.ask('POST', 'day', { list: 'tasks', drop: 't1' }, { origin: 'http://evil.example' })).status).toBe(403)
  const again = await (await aura({ DATA_DIR: first.dir })).watch()
  await vi.waitFor(() => expect(again.text).toContain('event: day'))
  expect(JSON.parse(again.text.match(/event: day\ndata: (.*)/)![1])).toEqual({ rev: 0, tasks: [{ id: 't1', text: 'Pay rent', done: true }], reminders: [{ id: 'r1', text: 'Bins out', at: '2026-12-28T18:00' }], notes: [{ id: 'n1', text: 'Lisbon\nin March', edited: 5 }] })
})

test('refuses furniture it doesn’t know instead of dropping it', async () => {
  const { ask, dir } = await aura(), home = testHome()
  await ask('PUT', 'home', home)
  const before = readFileSync(join(dir, 'home.json'), 'utf8')
  const newer = { ...home, rooms: home.rooms.map((r, n) => (n ? r : { ...r, items: [...r.items, { ...r.items[0], id: 'new', type: 'hoverboard' }] })) }
  const res = await ask('PUT', 'home', newer)
  expect(res.status).toBe(409)
  expect((await res.json() as any).error).toContain('Not saved')
  expect(readFileSync(join(dir, 'home.json'), 'utf8')).toBe(before)
})
