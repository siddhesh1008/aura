import { randomUUID } from 'node:crypto'
import { PRINTERS_MAX, type Printer } from '../../src/printer'
import { bambu } from './bambu'
import { PrinterProblem, type Connector, type Settings, type Update } from './connector'

const CONNECTORS: Record<string, Connector> = { bambu }
const FIRST_ANSWER = 25_000, TELL_EVERY = 1000, NAME_MAX = 40

interface Saved { id: string; kind: string; name: string; settings: Settings }
interface Live extends Saved { link: { close(): void }; now: Update; lastSeen: number | null }

export function createPrinters(stored: unknown, save: (data: Saved[]) => void, changed: () => void) {
  const list: Live[] = []
  let closed = false, soon: NodeJS.Timeout | undefined, told = ''
  const view = (): Printer[] => list.map(({ id, kind, name, settings, now, lastSeen }) => ({ id, kind, name: name || now.model || '3D printer', model: now.model, host: settings.host ?? '', online: now.online, lastSeen: now.online ? null : lastSeen, error: now.error, report: now.report }))
  /** Printers report every second. Browsers only hear about real changes. */
  const tell = () => { soon ??= setTimeout(() => { soon = undefined; const next = JSON.stringify(view()); if (closed || next === told) return; told = next; changed() }, TELL_EVERY).unref() }
  const start = (saved: Saved, heard?: (now: Update) => void): Live => {
    const live: Live = { ...saved, link: { close() {} }, now: { online: false, error: '', model: '', report: null }, lastSeen: null }
    live.link = CONNECTORS[saved.kind].open(saved.settings, (now) => { live.now = now; if (now.online) live.lastSeen = Date.now(); heard?.(now); if (list.includes(live)) tell() })
    return live
  }
  const store = () => { save(list.map(({ id, kind, name, settings }) => ({ id, kind, name, settings }))); changed() }
  for (const p of Array.isArray(stored) ? stored : []) {
    if (typeof p?.id !== 'string' || !Object.hasOwn(CONNECTORS, p.kind)) continue
    try { list.push(start({ id: p.id, kind: p.kind, name: String(p.name ?? ''), settings: CONNECTORS[p.kind].read(p.settings) })) } catch { /* saved by a version that asked for something else: add it again */ }
  }

  const find = (id: unknown) => { const p = list.find((x) => x.id === id); if (!p) throw new PrinterProblem(404, 'That printer is no longer here.'); return p }
  const nameOf = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)
  return {
    /** Never includes access codes or serial numbers. */
    view,
    /** Waits for the printer to answer, so a typing mistake is noticed while the person can still fix it. */
    add: async (data: any) => {
      if (!Object.hasOwn(CONNECTORS, String(data?.kind))) throw new PrinterProblem(400, 'Aura can’t connect to that kind of printer yet.')
      const connector = CONNECTORS[data.kind], settings = connector.read(data)
      const known = () => list.findIndex((p) => p.kind === data.kind && connector.key(p.settings) === connector.key(settings))
      const room = () => { if (known() < 0 && list.length >= PRINTERS_MAX) throw new PrinterProblem(409, 'That’s as many printers as Aura can hold. Remove one first.') }
      room()
      let live: Live | undefined
      try {
        await new Promise<void>((done, fail) => {
          const timer = setTimeout(() => fail(new PrinterProblem(502, 'The printer accepted the connection but sent nothing. Check the serial number.')), FIRST_ANSWER)
          live = start({ id: randomUUID(), kind: data.kind, name: nameOf(data.name), settings }, (now) => {
            if (now.report) { clearTimeout(timer); done() } else if (now.error) { clearTimeout(timer); fail(new PrinterProblem(502, now.error)) }
          })
        })
        if (closed) throw new PrinterProblem(503, 'Aura is restarting. Please try again.')
        room()
      } catch (e) { live?.link.close(); throw e }
      const at = known()
      if (at < 0) list.push(live!)
      else { const [old] = list.splice(at, 1, live!); old.link.close(); live!.id = old.id; live!.name ||= old.name }
      store()
    },
    change: (data: any) => { const p = find(data?.id); p.name = nameOf(data.name) || p.name; store() },
    remove: (data: any) => { const p = find(data?.id); p.link.close(); list.splice(list.indexOf(p), 1); store() },
    close: () => { closed = true; clearTimeout(soon); for (const p of list) p.link.close() },
  }
}
