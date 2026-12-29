import type { Item, Mood } from './model'
import { domainOf, type Entities, type Entity } from './protocol'
import { SKIES, SKY_NAMES, type Sky } from './weather'

/** What Home Assistant's states mean for the rooms. */

export const missing = (e?: Entity) => !e || e.state === 'unavailable' || e.state === 'unknown'

/** Whether a light, the TV or a radiator should shine. */
export function isOn(e?: Entity): boolean {
  if (!e || missing(e)) return false
  if (domainOf(e.id) === 'climate') return e.attrs.hvac_action === 'heating'
  if (domainOf(e.id) === 'media_player') return !['off', 'standby'].includes(e.state)
  return e.state === 'on'
}
/** Doors and windows that stand open, however the device reports it. */
export function isOpen(e?: Entity): boolean {
  if (!e) return false
  return domainOf(e.id) === 'binary_sensor' ? e.state === 'on' : domainOf(e.id) === 'cover' ? !missing(e) && e.state !== 'closed' : e.state === 'open'
}
export const closedPart = (e?: Entity) => (!e || missing(e) ? 0 : typeof e.attrs.current_position === 'number' ? 1 - e.attrs.current_position / 100 : e.state === 'closed' ? 1 : 0)

export function kelvinToRgb(k: number): [number, number, number] {
  const t = Math.min(12000, Math.max(1000, k)) / 100, c = (v: number) => Math.round(Math.min(255, Math.max(0, v)))
  return t <= 66
    ? [255, c(99.47 * Math.log(t) - 161.12), t <= 19 ? 0 : c(138.52 * Math.log(t - 10) - 305.04)]
    : [c(329.7 * (t - 60) ** -0.1332), c(288.12 * (t - 60) ** -0.0755), 255]
}
const hex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** The colour a light has now, or the one from the design when it doesn't say. */
export function colourOf(item: Item, e?: Entity): string {
  const design = item.glow ?? '#ffc58a'
  if (!e || domainOf(e.id) !== 'light') return design
  const { rgb_color: rgb, color_temp_kelvin: k } = e.attrs
  if (typeof k === 'number') return hex(kelvinToRgb(k))
  return Array.isArray(rgb) && rgb.length === 3 ? hex(rgb) : design
}
export const levelOf = (e?: Entity) => (e && typeof e.attrs.brightness === 'number' ? e.attrs.brightness / 255 : 1)

export function moodOf(sun: Entity | undefined, now: Date): Mood {
  const h = sun?.attrs.elevation
  if (typeof h === 'number') return h > 6 ? 'day' : h > -6 ? 'dusk' : 'night'
  const hour = now.getHours()
  return hour >= 8 && hour < 17 ? 'day' : hour >= 6 && hour < 20 ? 'dusk' : 'night'
}
export function skyOf(condition: string | undefined, mood: Mood): Sky | undefined {
  const sky = condition && SKY_NAMES.find((s) => SKIES[s].states.includes(condition)) || undefined
  return sky === 'sunny' && mood === 'night' ? 'night' : sky
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replaceAll('_', ' ')
export const degrees = (v: unknown) => (typeof v === 'number' ? `${Math.round(v * 10) / 10}°` : '')

/** The state in words. */
export function reading(e?: Entity): string {
  if (!e) return 'Not found'
  if (missing(e)) return 'Unavailable'
  const { device_class: kind, unit_of_measurement: unit } = e.attrs, on = e.state === 'on'
  switch (domainOf(e.id)) {
    case 'binary_sensor':
      if (['door', 'window', 'garage_door', 'opening'].includes(String(kind))) return on ? 'Open' : 'Closed'
      if (['motion', 'occupancy', 'presence'].includes(String(kind))) return on ? 'Someone’s here' : 'Nobody here'
      return on ? 'On' : 'Off'
    case 'sensor': {
      const n = e.state.trim() === '' ? NaN : Number(e.state), text = Number.isNaN(n) ? upper(e.state) : String(Math.round(n * 10) / 10)
      return typeof unit !== 'string' ? text : /^°/.test(unit) ? `${text}°` : `${text} ${unit}`
    }
    case 'climate': return degrees(e.attrs.current_temperature) || upper(e.state)
    case 'light': return on ? (typeof e.attrs.brightness === 'number' ? `${Math.max(1, Math.round(e.attrs.brightness / 2.55))}%` : 'On') : 'Off'
    default: return upper(e.state)
  }
}

export const lightsIn = (items: Item[]) => [...new Set(items.filter((i) => ['floorLamp', 'tableLamp', 'pendant', 'wallLight'].includes(i.type) && i.entity).map((i) => i.entity))]

/** "2 lights on, 21.4°" */
export function summary(items: Item[], entities: Entities): string {
  const lights = lightsIn(items), on = lights.filter((id) => isOn(entities[id])).length
  const warm = items.map((i) => entities[i.entity]).find((e) => e && !missing(e) && (e.attrs.device_class === 'temperature' || domainOf(e.id) === 'climate'))
  const open = items.filter((i) => i.type === 'door' && isOpen(entities[i.entity])).length
  return [lights.length ? (on ? `${on} ${on === 1 ? 'light' : 'lights'} on` : 'Lights off') : '', warm ? reading(warm) : '', open ? 'Door open' : ''].filter(Boolean).join(', ')
}
