import { CATALOG, clampItem, LIMITS, makeItem, resizeItem, sizeLimits, standardSize, VARIANTS, WALL_NAMES, wrapAngle, type Design, type FloorKind, type Item, type ItemType, type Mood, type Room, type Seats, type Size } from './model'
import { isWeather, SKY_NAMES } from './weather'

/** The rooms on the dashboard. Everything read from a file or a request goes through here. */

const NAME_MAX = 60, ITEMS_MAX = 300, ROOMS_MAX = 40
export const FILE_MAX = 5_000_000

export interface HomeRoom extends Design { id: string }
export interface Home {
  rooms: HomeRoom[]
  /** 'auto' follows the sun in Home Assistant. */
  daylight: 'auto' | Mood
}

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, fallback: number, lo = -100, hi = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback)
const colour = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback)
const oneOf = <T,>(v: unknown, options: readonly T[], fallback: T) => (options.includes(v as T) ? (v as T) : fallback)
export const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim() : '')

function readRoom(v: Loose): Room {
  return {
    name: cleanName(v.name) || 'Room',
    width: num(v.width, 5, LIMITS.min, LIMITS.max),
    depth: num(v.depth, 4.2, LIMITS.min, LIMITS.max),
    height: num(v.height, 2.6, 2, 4),
    wall: colour(v.wall, '#8fa79b'),
    floor: oneOf<FloorKind>(v.floor, ['oak', 'walnut', 'tile', 'carpet'], 'oak'),
    mood: oneOf<Mood>(v.mood, ['day', 'dusk', 'night'], 'dusk'),
    azimuth: wrapAngle(num(v.azimuth, 42, -360, 360)),
    elevation: num(v.elevation, 32, 15, 65),
    ...(typeof v.weather === 'string' && isWeather(v.weather) ? { weather: v.weather } : {}),
    ...(SKY_NAMES.includes(v.sky as never) ? { sky: v.sky as Room['sky'] } : {}),
  }
}

function readItem(v: unknown, room: Room): Item | undefined {
  if (!isObject(v) || typeof v.type !== 'string' || !Object.hasOwn(CATALOG, v.type)) return
  const type = v.type as ItemType, def = CATALOG[type], base = makeItem(type)
  const item: Item = {
    ...base,
    x: num(v.x, 0), y: num(v.y, base.y), z: num(v.z, 0), rot: num(v.rot, 0),
    color: colour(v.color, base.color),
    entity: typeof v.entity === 'string' ? v.entity.trim().slice(0, 255) : '',
    on: v.on === true,
  }
  if (def.emits) item.glow = colour(v.glow, base.glow!)
  if (def.mount === 'wall') item.wall = oneOf(v.wall, WALL_NAMES, 'back')
  if (type === 'sofa' && [2, 3, 4].includes(v.seats as number)) item.seats = v.seats as Seats
  if (typeof v.variant === 'string' && Object.hasOwn(VARIANTS[type]?.options ?? {}, v.variant)) item.variant = v.variant
  if (Array.isArray(v.size) && v.size.length === 3) {
    const size = standardSize(item).map((n, axis) => num((v.size as unknown[])[axis], n, 0.001)) as Size
    const sized = { ...item, size }, { min, max } = sizeLimits(sized, room)
    if (size.every((n, axis) => n >= min[axis] - 0.002 && n <= max[axis] + 0.002)) return clampItem(sized, room)
    return resizeItem([item], item.id, size, room)[0]
  }
  return clampItem(item, room)
}

const idOf = (v: unknown) => (typeof v === 'string' && /^[a-z0-9-]{1,64}$/i.test(v) ? v : undefined)

/** Checks one design. Anything missing or odd becomes a sensible default; unknown furniture is left out. */
function readDesign(v: unknown): { design: Design; skipped: number } | undefined {
  if (!isObject(v) || !isObject(v.room) || !Array.isArray(v.items)) return
  const room = readRoom(v.room), seen = new Set<string>()
  const items = v.items.slice(0, ITEMS_MAX).flatMap((raw) => {
    const item = readItem(raw, room)
    if (!item) return []
    const id = idOf((raw as Loose).id)
    if (id && !seen.has(id)) item.id = id
    seen.add(item.id)
    return [item]
  })
  return { design: { room, items }, skipped: v.items.length - items.length }
}

export const slug = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'room'

/** "bedroom", then "bedroom-2" and so on. `setup` is a page of its own. */
export function freeId(name: string, taken: string[]) {
  const base = slug(name)
  for (let n = 1; ; n++) { const id = n === 1 ? base : `${base}-${n}`; if (id !== 'setup' && !taken.includes(id)) return id }
}

/** Whether there is furniture that this version of Aura doesn't know. Reading the home would leave it out. */
export const hasUnknown = (v: unknown) => isObject(v) && Array.isArray(v.rooms) && v.rooms.some((r) => isObject(r) && Array.isArray(r.items) && r.items.some((i) => isObject(i) && typeof i.type === 'string' && !Object.hasOwn(CATALOG, i.type)))

export function readHome(v: unknown): Home | undefined {
  if (!isObject(v) || !Array.isArray(v.rooms)) return
  const rooms: HomeRoom[] = []
  for (const raw of v.rooms.slice(0, ROOMS_MAX)) {
    const read = readDesign(raw)
    if (!read) continue
    const wanted = idOf((raw as Loose).id), taken = rooms.map((r) => r.id)
    rooms.push({ id: wanted && wanted !== 'setup' && !taken.includes(wanted) ? wanted : freeId(read.design.room.name, taken), ...read.design })
  }
  return { rooms, daylight: oneOf<Home['daylight']>(v.daylight, ['auto', 'day', 'dusk', 'night'], 'auto') }
}

/** Reads a file downloaded from Room Designer. Throws a message that can be shown as it is. */
export function parseFile(text: string): { designs: Design[]; skipped: number } {
  const wrong = 'This isn’t a Room Designer preset file.'
  let data: unknown
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { throw new Error(wrong) }
  if (!isObject(data) || data.app !== 'room-designer' || !Array.isArray(data.presets)) throw new Error(wrong)
  if (typeof data.version === 'number' && data.version > 1) throw new Error('This file comes from a newer version of Room Designer.')
  const read = data.presets.flatMap((p) => {
    const one = readDesign(p)
    // People name the preset, not always the room inside it.
    if (one && isObject(p)) one.design.room.name = cleanName(p.name) || one.design.room.name
    return one ?? []
  })
  if (!read.length) throw new Error('There is no room in this file.')
  return { designs: read.map((r) => r.design), skipped: read.reduce((n, r) => n + r.skipped, 0) }
}

/** Reads a room that Room Designer put in a link. Throws a message that can be shown as it is. */
export function parseLink(data: string) {
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))) } catch { throw new Error('This link is incomplete. Go back to Room Designer and choose Add to Aura again.') }
  const { designs, skipped } = parseFile(text)
  return { design: designs[0], skipped }
}

/** A new version of a room that keeps its address, and the devices the new version doesn't name. */
export function updated(old: HomeRoom, next: Design): HomeRoom {
  const only = (items: Item[], type: ItemType) => { const same = items.filter((i) => i.type === type); return same.length === 1 ? same[0] : undefined }
  const items = next.items.map((i) => {
    if (i.entity) return i
    // The same item, or the only one of its kind in both versions. Anything less certain stays unconnected.
    const was = old.items.find((o) => o.id === i.id && o.type === i.type) ?? (only(next.items, i.type) && only(old.items, i.type))
    return was?.entity ? { ...i, entity: was.entity } : i
  })
  const weather = next.room.weather ?? old.room.weather
  return { id: old.id, room: { ...next.room, ...(weather ? { weather } : {}) }, items }
}

export const entitiesOf = ({ rooms }: Home) => new Set(rooms.flatMap(({ room, items }) => [room.weather ?? '', ...items.map((i) => i.entity)]).filter(Boolean))
