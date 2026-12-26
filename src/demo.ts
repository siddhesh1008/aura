import type { Home, HomeRoom } from './home'
import { clampItem, findSpot, makeItem, TEMPLATES, type Design, type Item, type ItemType } from './model'
import { applied, domainOf, type Action, type Entities, type Entity } from './protocol'

/** A pretend home that lives in this browser tab. It never talks to the server. */

const KIND: Partial<Record<ItemType, [string, string]>> = {
  tableLamp: ['light', 'Table lamp'], floorLamp: ['light', 'Floor lamp'], pendant: ['light', 'Ceiling light'], wallLight: ['light', 'Wall light'],
  tv: ['media_player', 'TV'], radiator: ['climate', 'Heating'], sensor: ['sensor', 'Temperature'], door: ['binary_sensor', 'Door'], window: ['cover', 'Blind'],
}
const NAMES = new Map<string, string>()

function wire(id: string, { room, items }: Design): HomeRoom {
  const count = new Map<string, number>()
  return {
    id, room: { ...room, weather: 'weather.home' },
    items: items.map((item, n) => {
      const kind = KIND[item.type]
      if (!kind) return { ...item, id: `${id}-${n}` }
      const at = (count.get(kind[1]) ?? 0) + 1, name = at > 1 ? `${kind[1]} ${at}` : kind[1]
      count.set(kind[1], at)
      const entity = `${kind[0]}.${`${room.name} ${name}`.toLowerCase().replaceAll(' ', '_')}`
      NAMES.set(entity, `${room.name} ${name}`)
      return { ...item, id: `${id}-${n}`, entity }
    }),
  }
}
const withItem = (d: Design, type: ItemType, patch?: Partial<Item>): Design => {
  const item = makeItem(type, patch)
  return { ...d, items: [...d.items, patch ? clampItem(item, d.room) : findSpot(item, d.items, d.room)] }
}

export function sampleHome(): Home {
  const living = withItem(TEMPLATES['Living room'](), 'radiator', { wall: 'left', z: -0.9 })
  const bedroom = withItem(TEMPLATES.Bedroom(), 'radiator', { wall: 'left', z: -0.55 })
  let office = TEMPLATES['Home office']()
  office = { ...office, items: office.items.map((i) => (i.type === 'sensor' ? clampItem({ ...i, wall: 'back', x: 1.3, y: 1.6 }, office.room) : i)) }
  office = withItem(office, 'door', { wall: 'back', x: -1.15 })
  return { daylight: 'auto', rooms: [wire('living-room', living), wire('bedroom', bedroom), wire('home-office', office)] }
}

const ON = ['light.living_room_table_lamp', 'light.living_room_floor_lamp', 'light.bedroom_table_lamp', 'light.home_office_floor_lamp', 'light.home_office_table_lamp']
const LEVEL: Record<string, number> = { 'light.bedroom_table_lamp': 90, 'light.home_office_floor_lamp': 150 }

/** Makes up a device for any entity, so rooms imported into the demo work too. */
function invent(id: string, n: number): Entity {
  const name = NAMES.get(id) ?? (id.split('.')[1] ?? id).replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
  const e = (state: string, attrs = {}): Entity => ({ id, name, state, attrs })
  switch (domainOf(id)) {
    case 'light': return e(ON.includes(id) || (!NAMES.has(id) && n % 2 === 0) ? 'on' : 'off', { brightness: LEVEL[id] ?? 210, color_temp_kelvin: 2700, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500, supported_color_modes: ['color_temp', 'hs'] })
    case 'media_player': return e('off', { volume_level: 0.35, media_title: 'Evening jazz' })
    case 'climate': return e('heat', { current_temperature: 20.2 - (n % 3) * 0.4, temperature: 21, target_temp_step: 0.5, min_temp: 7, max_temp: 30, hvac_action: 'heating', hvac_modes: ['off', 'heat'] })
    case 'cover': return e('open', { current_position: 100, device_class: 'blind' })
    case 'sensor': return e((21.4 - (n % 3) * 0.7).toFixed(1), { unit_of_measurement: '°C', device_class: 'temperature' })
    case 'binary_sensor': return e('off', { device_class: /window/.test(id) ? 'window' : 'door' })
    case 'weather': return e('rainy', { temperature: 7, temperature_unit: '°C' })
    case 'lock': return e('locked')
    default: return e('off')
  }
}

export class Demo {
  private entities: Entities = {}
  private timer: ReturnType<typeof setInterval>
  constructor(private onChange: (e: Entities) => void) { this.timer = setInterval(() => this.tick(), 5000) }
  stop() { clearInterval(this.timer) }

  use(ids: Iterable<string>) {
    let n = 0
    const next: Entities = {}
    for (const id of ids) next[id] = this.entities[id] ?? invent(id, n++)
    this.publish(next)
  }
  act(id: string, action: Action) {
    const e = this.entities[id]
    if (e) this.publish({ ...this.entities, [id]: this.heat(applied(e, action)) })
  }
  private heat(e: Entity): Entity {
    if (domainOf(e.id) !== 'climate') return e
    const now = Number(e.attrs.current_temperature), goal = Number(e.attrs.temperature)
    return { ...e, attrs: { ...e.attrs, hvac_action: e.state === 'off' ? 'off' : now < goal ? 'heating' : 'idle' } }
  }
  /** Rooms warm up while the heating is on, and cool down when it isn't. */
  private tick() {
    const next = { ...this.entities }
    for (const e of Object.values(next)) if (domainOf(e.id) === 'climate') {
      const now = Number(e.attrs.current_temperature), step = e.attrs.hvac_action === 'heating' ? 0.1 : now > 17 ? -0.1 : 0
      next[e.id] = this.heat({ ...e, attrs: { ...e.attrs, current_temperature: Math.round((now + step) * 10) / 10 } })
    }
    this.publish(next)
  }
  private publish(next: Entities) { this.entities = next; this.onChange(next) }
}
