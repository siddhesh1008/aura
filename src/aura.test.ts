import { expect, test } from 'vitest'
import { sampleHome } from './demo'
import { colourOf, isOn, moodOf, reading, skyOf } from './entities'
import { entitiesOf, freeId, parseFile, parseLink, readHome, updated } from './home'
import { makeItem, TEMPLATES } from './model'
import { allows, type Entity } from './protocol'

const e = (id: string, state: string, attrs = {}): Entity => ({ id, name: id, state, attrs })

test('a home survives being saved and read', () => {
  const home = sampleHome()
  expect(readHome(JSON.parse(JSON.stringify(home)))).toEqual(home)
  expect(entitiesOf(home).size).toBeGreaterThan(12)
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
  expect(skyOf(e('weather.a', 'pouring'), 'day')).toBe('rain')
  expect(colourOf(makeItem('tableLamp'), e('light.a', 'on', { rgb_color: [255, 0, 16] }))).toBe('#ff0010')
})

test('locks and garage doors can’t be opened', () => {
  expect(allows(e('lock.front', 'locked'), { do: 'open' })).toBe(false)
  expect(allows(e('cover.garage', 'closed', { device_class: 'garage' }), { do: 'open' })).toBe(false)
  expect(allows(e('cover.blind', 'closed', { device_class: 'blind' }), { do: 'open' })).toBe(true)
})
