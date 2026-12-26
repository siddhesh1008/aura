import { domainOf, type Action } from '../src/protocol'

export interface Service { domain: string; service: string; data: Record<string, unknown> }

const between = (v: unknown, lo: number, hi: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error('That value is out of range.')
  return v
}

/** Turns a tap on the dashboard into a Home Assistant service call. Input comes from the network, so nothing is trusted. */
export function toService(entity: string, a: Action): Service {
  const domain = domainOf(entity), call = (service: string, data = {}, d = domain): Service => ({ domain: d, service, data: { entity_id: entity, ...data } })
  switch (a.do) {
    case 'power': return call(a.on === true ? 'turn_on' : 'turn_off', {}, 'homeassistant')
    case 'brightness': return between(a.pct, 0, 100) ? call('turn_on', { brightness_pct: Math.round(a.pct) }) : call('turn_off')
    case 'kelvin': return call('turn_on', { color_temp_kelvin: Math.round(between(a.k, 1000, 12000)) })
    case 'rgb': {
      if (!Array.isArray(a.rgb) || a.rgb.length !== 3) throw new Error('That isn’t a colour.')
      return call('turn_on', { rgb_color: a.rgb.map((c) => Math.round(between(c, 0, 255))) })
    }
    case 'temperature': return call('set_temperature', { temperature: between(a.value, -20, 120) })
    case 'mode': {
      if (typeof a.mode !== 'string' || !/^[a-z_]{1,20}$/.test(a.mode)) throw new Error('That isn’t a heating mode.')
      return call('set_hvac_mode', { hvac_mode: a.mode })
    }
    case 'volume': return call('volume_set', { volume_level: between(a.pct, 0, 100) / 100 })
    case 'playPause': return call('media_play_pause')
    case 'position': return call('set_cover_position', { position: Math.round(between(a.pct, 0, 100)) })
    case 'open': return call('open_cover')
    case 'close': return call('close_cover')
    case 'stop': return call('stop_cover')
    default: throw new Error('Aura doesn’t know that action.')
  }
}
