import { randomUUID } from 'node:crypto'
import { SETS_MAX, type Panel, type PanelAction, type PanelSet } from '../../src/panels'
import { askKey, Device, dropKey, PanelProblem, readHost } from './device'

const NAME_MAX = 40
/** The pattern is kept too, so it can be drawn while the panels are off the network. */
interface Saved { id: string; name: string; host: string; key: string; serial: string; model: string; spin: number; panels: Panel[]; turned: number }
interface Live extends Saved { device: Device }

const nameOf = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)
const isPanel = (p: any): p is Panel => ['id', 'x', 'y', 'o', 'kind'].every((k) => Number.isFinite(p?.[k]))

export function createPanels(stored: unknown, save: (data: Saved[]) => void, changed: () => void, pause?: number) {
  const list: Live[] = []
  let closed = false, pairing = false, told = ''
  const store = () => save(list.map(({ device: _, ...s }) => s))
  /** Never includes keys or serial numbers. */
  const view = (): PanelSet[] => list.map(({ id, name, host, model, spin, panels, turned, device: { now, online, error } }) => ({
    id, name, model, host: host.replace(/:16021$/, ''), online, error, panels, turned, spin,
    on: !!now?.on, brightness: now?.brightness ?? 0, scene: now?.scene ?? '', scenes: now?.scenes ?? [], look: now?.look ?? { kind: 'unknown' },
  }))
  const tell = () => { const next = JSON.stringify(view()); if (closed || next === told) return; told = next; changed() }
  const open = (s: Saved): Live => {
    const live: Live = { ...s, device: new Device(s.host, s.key, () => {
      const { now } = live.device
      if (!list.includes(live)) return
      if (now && JSON.stringify([now.panels, now.turned]) !== JSON.stringify([live.panels, live.turned])) { live.panels = now.panels; live.turned = now.turned; store() }
      tell()
    }, pause) }
    return live
  }
  for (const s of Array.isArray(stored) ? stored : []) {
    if (typeof s?.id !== 'string' || typeof s.key !== 'string' || typeof s.host !== 'string') continue
    const live = open({ id: s.id, name: nameOf(s.name) || 'Nanoleaf', host: s.host, key: s.key, serial: String(s.serial ?? ''), model: String(s.model ?? ''), spin: Number(s.spin) || 0, panels: Array.isArray(s.panels) ? s.panels.filter(isPanel) : [], turned: Number(s.turned) || 0 })
    list.push(live); void live.device.follow()
  }
  const find = (id: unknown) => { const s = list.find((x) => x.id === id); if (!s) throw new PanelProblem(404, 'Those panels are no longer here.'); return s }

  const pair = async (data: any) => {
    const host = readHost(data?.host), there = list.find((s) => s.host === host)
    if (there && await there.device.read().then(() => true, () => false)) throw new PanelProblem(409, `These panels are already here, as ${there.name}.`)
    if (!there && list.length >= SETS_MAX) throw new PanelProblem(409, 'That’s as many sets of panels as Aura can hold. Remove one first.')
    const key = await askKey(host), first = new Device(host, key, () => {})
    try { await first.read() } catch (e) { await dropKey(host, key).catch(() => {}); throw e }
    const now = first.now!, old = list.find((s) => (now.serial ? s.serial === now.serial : s.host === host))
    const live = open({ id: old?.id ?? randomUUID(), name: nameOf(data.name) || old?.name || nameOf(now.name) || 'Nanoleaf', host, key, serial: now.serial, model: now.model, spin: old?.spin ?? 0, panels: now.panels, turned: now.turned })
    live.device.now = now; live.device.online = true
    // The same panels again, perhaps at a new address: keep one key, not two.
    if (old) { old.device.close(); list[list.indexOf(old)] = live; await dropKey(host, old.key).catch(() => {}) } else list.push(live)
    store(); tell()
    if (closed) return
    void live.device.follow()
  }

  return {
    view,
    add: async (data: any) => {
      // Every pairing uses up one of the few keys the panels keep.
      if (pairing) throw new PanelProblem(409, 'Aura is already pairing. Wait a moment.')
      pairing = true
      try { await pair(data) } finally { pairing = false }
    },
    change: (data: any) => {
      const s = find(data?.id)
      if (data.name !== undefined) s.name = nameOf(data.name) || s.name
      if (Number.isFinite(data.spin)) s.spin = ((Math.round(data.spin) % 360) + 360) % 360
      store(); tell()
    },
    /** Says whether the key could be given back. */
    remove: async (data: any) => {
      const s = find(data?.id)
      s.device.close(); list.splice(list.indexOf(s), 1); store(); tell()
      return { returned: await dropKey(s.host, s.key).then(() => true, (e) => e.code === 410) }
    },
    act: async (data: any) => {
      const s = find(data?.id), a = data.action as PanelAction | undefined
      if (a?.do === 'power' && typeof a.on === 'boolean') await s.device.act({ do: 'power', on: a.on })
      else if (a?.do === 'brightness' && Number.isFinite(a.pct)) await s.device.act({ do: 'brightness', pct: Math.min(100, Math.max(1, Math.round(a.pct))) })
      else if (a?.do === 'scene' && s.device.now?.scenes.some((x) => x.name === a.name)) await s.device.act({ do: 'scene', name: a.name })
      else throw new PanelProblem(400, 'The panels can’t do that.')
    },
    close: () => { closed = true; for (const s of list) s.device.close() },
  }
}
