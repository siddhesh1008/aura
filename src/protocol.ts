import type { Outside, Place } from './outside'

/** What the browser and Aura's server say to each other. */

export interface Entity { id: string; name: string; state: string; attrs: Record<string, unknown> }
export type Entities = Record<string, Entity>

export interface Status {
  /** Someone has connected a Home Assistant. */
  configured: boolean
  online: boolean
  url: string
  /** When Home Assistant was last heard from, in milliseconds. */
  lastSeen: number | null
  error: string
  /** The connection comes from the container's settings and can't be changed in the browser. */
  managed: boolean
}

/** The weather outside. `now` is empty until it is known. */
export interface WeatherNow { place: Place | null; fahrenheit: boolean; now: Outside | null; error: string }

export type Action =
  | { do: 'power'; on: boolean }
  | { do: 'brightness' | 'volume' | 'position'; pct: number }
  | { do: 'kelvin'; k: number }
  | { do: 'rgb'; rgb: [number, number, number] }
  | { do: 'temperature'; value: number }
  | { do: 'mode'; mode: string }
  | { do: 'playPause' | 'open' | 'close' | 'stop' }

export const domainOf = (id: string) => id.split('.')[0]
export const isEntityId = (id: string) => /^[a-z_]+\.[a-z0-9_]+$/.test(id)

const SWITCHES = ['light', 'switch', 'input_boolean', 'media_player']
const ALLOWED: Record<string, Action['do'][]> = {
  light: ['power', 'brightness', 'kelvin', 'rgb'],
  switch: ['power'],
  input_boolean: ['power'],
  media_player: ['power', 'volume', 'playPause'],
  climate: ['temperature', 'mode'],
  cover: ['position', 'open', 'close', 'stop'],
}
export const canSwitch = (id: string) => SWITCHES.includes(domainOf(id))

/** Locks, garage doors, gates and doors only show their state. */
export const guarded = (e: Entity) => domainOf(e.id) === 'lock' || (domainOf(e.id) === 'cover' && ['garage', 'gate', 'door'].includes(String(e.attrs.device_class)))
export const allows = (e: Entity, action: Action) => !guarded(e) && !!ALLOWED[domainOf(e.id)]?.includes(action.do)

/** Attributes the dashboard uses. The rest stays on the server. */
export const ATTRS = [
  'brightness', 'rgb_color', 'color_temp_kelvin', 'min_color_temp_kelvin', 'max_color_temp_kelvin', 'supported_color_modes',
  'current_temperature', 'temperature', 'target_temp_step', 'min_temp', 'max_temp', 'hvac_action', 'hvac_modes',
  'volume_level', 'media_title', 'media_artist', 'current_position', 'device_class', 'unit_of_measurement', 'temperature_unit', 'elevation',
]

/** The state an action should lead to. Shown at once, until Home Assistant reports the real one. */
export function applied(e: Entity, a: Action): Entity {
  const set = (state: string, attrs = {}) => ({ ...e, state, attrs: { ...e.attrs, ...attrs } })
  switch (a.do) {
    case 'power': return set(a.on ? 'on' : 'off')
    case 'brightness': return set(a.pct > 0 ? 'on' : 'off', a.pct > 0 ? { brightness: Math.round(a.pct * 2.55) } : {})
    case 'kelvin': return set('on', { color_temp_kelvin: a.k, rgb_color: undefined })
    case 'rgb': return set('on', { rgb_color: a.rgb, color_temp_kelvin: undefined })
    case 'temperature': return set(e.state, { temperature: a.value })
    case 'mode': return set(a.mode, a.mode === 'off' ? { hvac_action: 'off' } : {})
    case 'volume': return set(e.state, { volume_level: a.pct / 100 })
    case 'position': return set(a.pct > 0 ? 'open' : 'closed', { current_position: a.pct })
    case 'open': return set('open', { current_position: 100 })
    case 'close': return set('closed', { current_position: 0 })
    case 'playPause': return set(e.state === 'playing' ? 'paused' : 'playing')
    case 'stop': return e
  }
}
