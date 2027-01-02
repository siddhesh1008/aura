import { designerUrl } from './designer'
import { expect, test, vi } from 'vitest'
import { dayKey, eventsOn, monthGrid } from './calendar'
import { edited, isDue, nextHour, NO_DAY, untilText, whenText } from './day'
import { testHome } from './fixture'
import { colourOf, isOn, moodOf, reading, skyOf } from './entities'
import { conditionOf, findPlaces, readOutside, readPlace } from './outside'
import { dayOf, fromToday, greeting, moodAt } from './forecast'
import { entitiesOf, freeId, parseFile, parseLink, readHome, updated } from './home'
import { makeItem, TEMPLATES } from './model'
import { allows, type Entity } from './protocol'
import { closeUp, limitZoom, zoomAround } from './scene/zoom'

const e = (id: string, state: string, attrs = {}): Entity => ({ id, name: id, state, attrs })

test('a home survives being saved and read', () => {
  const home = testHome()
  expect(readHome(JSON.parse(JSON.stringify(home)))).toEqual(home)
  expect(entitiesOf(home).size).toBe(4)
})

test('reads Room Designer files, using the preset’s name', () => {
  const design = TEMPLATES.Bedroom()
  design.items[0].entity = 'light.x'
  const file = JSON.stringify({ app: 'room-designer', version: 1, presets: [{ name: 'Guest room', room: design.room, items: [...design.items, { type: 'hot tub' }] }] })
  const { designs, skipped } = parseFile(file)
  expect(designs[0].room.name).toBe('Guest room')
  expect(designs[0].items[0].entity).toBe('light.x')
  expect(skipped).toBe(1)
  expect(() => parseFile('{"app":"other"}')).toThrow('isn’t a Room Designer')
})

test('reads a room from a link, and refuses half a link', () => {
  const file = JSON.stringify({ app: 'room-designer', version: 1, presets: [{ name: 'Büro 🌙', ...TEMPLATES.Bedroom() }] })
  const data = Buffer.from(file).toString('base64url')
  expect(parseLink(data).design.room.name).toBe('Büro 🌙')
  expect(() => parseLink(data.slice(0, 101))).toThrow('incomplete')
  expect(() => parseLink('')).toThrow()
})

test('knows the gaming chair and the 3D printer', () => {
  const { room } = TEMPLATES.Bedroom(), printer = { ...makeItem('printer'), variant: 'solo', entity: 'light.x2d_chamber_light' }
  const { design, skipped } = parseLink(Buffer.from(JSON.stringify({ app: 'room-designer', version: 1, presets: [{ name: 'Workshop', room, items: [makeItem('gamingChair'), printer] }] })).toString('base64url'))
  expect(skipped).toBe(0)
  expect(design.items.map((i) => [i.type, i.variant, i.entity])).toEqual([['gamingChair', undefined, ''], ['printer', 'solo', 'light.x2d_chamber_light']])
})

test('updating a room keeps devices only where it is sure', () => {
  const item = (type: 'tableLamp' | 'tv', id: string, entity = '') => ({ ...makeItem(type), id, entity }), { room } = TEMPLATES.Bedroom()
  const old = { id: 'den', room: { ...room, weather: 'weather.home' }, items: [item('tableLamp', 'a', 'light.a'), item('tableLamp', 'b', 'light.b'), item('tv', 'c', 'media_player.c')] }
  const next = updated(old, { room, items: [item('tableLamp', 'a'), item('tableLamp', 'x'), item('tv', 'y')] })
  expect(next.items.map((i) => i.entity)).toEqual(['light.a', '', 'media_player.c'])
  expect([next.id, next.room.weather]).toEqual(['den', 'weather.home'])
  expect(updated(old, { room, items: [item('tableLamp', 'a', 'light.new')] }).items[0].entity).toBe('light.new')
})

test('room addresses are unique and never clash with Setup', () => {
  expect(freeId('Living room', ['living-room'])).toBe('living-room-2')
  expect(freeId('Setup', [])).toBe('setup-2')
})

test('understands Home Assistant states', () => {
  expect(isOn(e('climate.a', 'heat', { hvac_action: 'idle' }))).toBe(false)
  expect(isOn(e('media_player.a', 'paused'))).toBe(true)
  expect(isOn(e('light.a', 'unavailable'))).toBe(false)
  expect(reading(e('sensor.a', '21.44', { unit_of_measurement: '°C' }))).toBe('21.4°')
  expect(reading(e('binary_sensor.a', 'on', { device_class: 'door' }))).toBe('Open')
  expect(moodOf(e('sun.sun', '', { elevation: -10 }), new Date())).toBe('night')
  expect(skyOf('pouring', 'day')).toBe('rain')
  expect(colourOf(makeItem('tableLamp'), e('light.a', 'on', { rgb_color: [255, 0, 16] }))).toBe('#ff0010')
})

test('locks and garage doors can’t be opened', () => {
  expect(allows(e('lock.front', 'locked'), { do: 'open' })).toBe(false)
  expect(allows(e('cover.garage', 'closed', { device_class: 'garage' }), { do: 'open' })).toBe(false)
  expect(allows(e('cover.blind', 'closed', { device_class: 'blind' }), { do: 'open' })).toBe(true)
})

const HOUR = 3_600_000
test('reads the weather service, in the time zone of the place', () => {
  const daily = { time: ['2026-12-28', '2026-12-29'], weather_code: [65, 71], temperature_2m_max: [9.4, null], temperature_2m_min: [3, -1], sunrise: ['2026-12-28T07:00', '2026-12-29T07:00'], sunset: ['2026-12-28T17:00', '2026-12-29T17:00'] }
  const out = readOutside({ utc_offset_seconds: 19_800, current: { temperature_2m: 7.6, relative_humidity_2m: 80, weather_code: 2, wind_speed_10m: 5 }, daily })
  expect(out).toMatchObject({ condition: 'partlycloudy', temperature: 7.6, humidity: 80, wind: 5 })
  expect(out.days).toEqual([{ date: '2026-12-28T00:00', condition: 'pouring', high: 9.4, low: 3 }, { date: '2026-12-29T00:00', condition: 'snowy', high: null, low: -1 }])
  const up = Date.parse('2026-12-28T07:00:00+05:30')
  expect(out.sun[0]).toEqual([up, up + 10 * HOUR])
  expect([-3 * HOUR, 0, 3 * HOUR, 10 * HOUR, 14 * HOUR].map((t) => moodAt(out.sun, new Date(up + t)))).toEqual(['night', 'dusk', 'day', 'dusk', 'night'])
  expect(moodAt([], new Date())).toBeUndefined()
  expect(() => readOutside({ error: true })).toThrow('can’t be read')
})

test('knows every kind of weather the service reports', () => {
  for (const code of [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]) expect(skyOf(conditionOf(code), 'day'), String(code)).toBeTruthy()
  expect([0, 48, 80, 86, 95].map((c) => skyOf(conditionOf(c), 'night'))).toEqual(['night', 'fog', 'rain', 'snow', 'storm'])
})

test('finds a town by name, with or without its postcode or country', async () => {
  const asked: string[] = [], at = { latitude: 1, longitude: 1 }
  const towns = [{ ...at, name: 'Neustadt', admin1: 'Upper Austria', country: 'Austria', postcodes: ['4710'] }, { ...at, name: 'Neustadt', admin1: 'Thüringen', country: 'Germany' }]
  const berlins = [{ ...at, name: 'Berlin', country: 'Germany', population: 3_426_354, postcodes: ['10967'] }, { ...at, name: 'Berlín', country: 'Mexico' }]
  vi.stubGlobal('fetch', async (to: string) => { const name = new URL(to).searchParams.get('name')!; asked.push(name); return Response.json(name.toLowerCase() === 'neustadt' ? { results: towns } : name === 'Berlin' ? { results: berlins } : {}) })
  const first = async (text: string) => (await findPlaces(text))[0]?.name
  for (const text of ['99762 neustadt', 'Neustadt 99762', '99762, Neustadt', 'Neustadt, Germany', 'neustadt germany', '99762 Neustadt, Thuringen']) expect(await first(text), text).toBe('Neustadt, Thüringen, Germany')
  for (const text of ['Neustadt', '4710 Neustadt', 'neustadt austria']) expect(await first(text), text).toBe('Neustadt, Upper Austria, Austria')
  expect(await first('10115 Berlin')).toBe('Berlin, Germany')
  asked.length = 0
  expect(await findPlaces('4710')).toEqual([]); expect(await findPlaces(' , ')).toEqual([])
  expect(asked).toEqual(['4710'])
  vi.unstubAllGlobals()
})

test('accepts only real places, and rounds them', () => {
  expect(readPlace({ name: ' Lisbon,  Portugal ', lat: 38.72509, lon: -9.1498, more: 1 })).toEqual({ name: 'Lisbon, Portugal', lat: 38.73, lon: -9.15 })
  for (const odd of [null, {}, { name: 'A', lat: '1', lon: 1 }, { name: 'A', lat: 91, lon: 0 }, { name: ' ', lat: 1, lon: 1 }]) expect(readPlace(odd)).toBeUndefined()
})

test('puts a forecast on the right day', () => {
  const day = (date: string) => ({ date, condition: 'sunny', high: 1, low: 0 }), days = [day('2026-12-27T00:00'), day('2026-12-28T00:00'), day('2026-12-29T00:00')]
  expect(dayOf(days[1].date).getDate()).toBe(28)
  const { today, next } = fromToday(days, new Date(2026, 11, 28, 22))
  expect([today, next]).toEqual([days[1], [days[2]]])
  expect([3, 9, 13, 20].map((h) => greeting(new Date(2026, 0, 1, h)))).toEqual(['Good evening', 'Good morning', 'Good afternoon', 'Good evening'])
})

test('understands Room Designer addresses, and refuses anything odd', () => {
  expect(designerUrl('192.168.1.20')).toBe('http://192.168.1.20:5183')
  expect(designerUrl('localhost:5190')).toBe('http://localhost:5190')
  expect(designerUrl('https://rooms.example.com/x')).toBe('https://rooms.example.com')
  for (const odd of ['', ' ', 'javascript://x', 'http://me:pw@x']) expect(designerUrl(odd)).toBe('')
})

test('a removed task goes back where it was', () => {
  const tasks = ['a', 'b', 'c'].map((id) => ({ id, text: id, done: false })), day = { ...NO_DAY, tasks }
  const without = edited(day, { list: 'tasks', drop: 'b' })
  expect(without.tasks.map((t) => t.id)).toEqual(['a', 'c'])
  expect(edited(without, { list: 'tasks', put: tasks[1], index: 1 })).toEqual(day)
})

test('says when a reminder is', () => {
  const now = new Date(2026, 11, 28, 17, 12, 30)
  expect(nextHour(now)).toBe('2026-12-28T18:00')
  expect(nextHour(new Date(2026, 11, 31, 23, 5))).toBe('2027-01-01T00:00')
  expect(untilText('2026-12-28T18:00', now)).toBe('in 48 min')
  expect(untilText('2026-12-28T20:00', now)).toBe('in 2 h 48 min')
  expect(untilText('2026-12-29T09:00', now)).toMatch(/^tomorrow, 9:00/)
  expect(whenText('2026-12-30T09:00', now)).toMatch(/^Wednesday, 9:00/)
  expect(whenText('2027-01-20T09:00', now)).toContain('2027')
  expect(isDue({ id: 'r', text: 'x', at: '2026-12-28T17:12' }, now)).toBe(true)
  expect(isDue({ id: 'r', text: 'x', at: '2026-12-28T17:13' }, now)).toBe(false)
})

test('puts events on the right days', () => {
  const ev = (title: string, start: string, end: string) => ({ id: title, calendar: 'c', title, place: '', start, end }), names = (d: number) => eventsOn(all, new Date(2026, 11, d)).map((x) => x.title)
  const all = [ev('Late', '2026-12-28T22:00:00', '2026-12-29T01:00:00'), ev('Midnight', '2026-12-28T20:00:00', '2026-12-29T00:00:00'), ev('Trip', '2026-12-28', '2026-12-30'), ev('Alarm', '2026-12-29T00:00:00', '2026-12-29T00:00:00')]
  expect(names(27)).toEqual([])
  expect(names(28)).toEqual(['Trip', 'Midnight', 'Late'])
  expect(names(29)).toEqual(['Trip', 'Late', 'Alarm'])
  expect(names(30)).toEqual([])
  expect(monthGrid(new Date(2026, 11, 28), 1).map(dayKey)).toMatchObject({ 0: '2026-11-30', 1: '2026-12-01', 41: '2027-01-10' })
  expect(dayKey(monthGrid(new Date(2026, 10, 1), 0)[0])).toBe('2026-11-01')
})

test('zooms into a room around the finger, and never past its edges', () => {
  const whole = { x: 1, y: 2, w: 10, h: 6 }, under = (f: typeof whole, u: number, v: number) => [f.x + (u - 0.5) * f.w, f.y - (v - 0.5) * f.h]
  const near = zoomAround(whole, whole, 2, 0.8, 0.3), nearer = zoomAround(whole, near, 4, 0.8, 0.3)
  for (const f of [near, nearer]) under(f, 0.8, 0.3).forEach((n, i) => expect(n).toBeCloseTo(under(whole, 0.8, 0.3)[i]))
  expect(nearer).toMatchObject({ w: 2.5, h: 1.5 })
  expect(zoomAround(whole, nearer, 1, 0, 1)).toEqual(whole)
  expect(closeUp(whole, 2, 99, -99)).toEqual({ x: 3.5, y: 0.5, w: 5, h: 3 })
  expect([limitZoom(0), limitZoom(3), limitZoom(99)]).toEqual([1, 3, 6])
})
