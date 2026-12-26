import { create } from 'zustand'
import { Demo, sampleHome } from './demo'
import { entitiesOf, type Home } from './home'
import { applied, type Action, type Entities, type Status } from './protocol'

export type Space = 'demo' | 'home'
/** How long to show what a tap should do before believing Home Assistant's own state again. */
const HOPE_MS = 4000

interface State {
  space?: Space
  home?: Home
  /** What the rooms show: reported states, with recent taps on top. */
  entities: Entities
  status?: Status
  /** Whether the browser can talk to Aura's server. */
  linked: boolean
  /** The room to show open in Setup, just after it arrived. */
  opened?: string
  note?: { text: string; bad?: boolean; undo?: () => void }
}
export const useAura = create<State>(() => ({ entities: {}, linked: true }))
const set = useAura.setState, get = useAura.getState

export const say = (text: string, more: { bad?: boolean; undo?: () => void } = {}) => set({ note: { text, ...more } })
const complain = (e: unknown) => say(e instanceof Error ? e.message : String(e), { bad: true })

let reported: Entities = {}
const hopes = new Map<string, { actions: Action[]; timer?: ReturnType<typeof setTimeout> }>()
const show = () => {
  const entities = { ...reported }
  for (const [id, { actions }] of hopes) if (entities[id]) entities[id] = actions.reduce(applied, entities[id])
  set({ entities })
}
const forget = (id: string) => { clearTimeout(hopes.get(id)?.timer); hopes.delete(id) }

export async function request<T>(method: string, path: string, data?: unknown): Promise<T> {
  let res: Response
  try { res = await fetch(`/api/${path}`, { method, ...(data === undefined ? {} : { body: JSON.stringify(data), headers: { 'content-type': 'application/json' } }) }) } catch { throw new Error('Aura’s server can’t be reached. Check that it’s running.') }
  const answer = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) throw new Error(answer.error ?? 'Something went wrong. Please try again.')
  return answer
}

let demo: Demo | undefined
let live: EventSource | undefined
let again: ReturnType<typeof setTimeout> | undefined

function openLive() {
  live = new EventSource('/api/live')
  const on = <T,>(name: string, use: (data: T) => void) => live!.addEventListener(name, (e) => use(JSON.parse((e as MessageEvent).data)))
  live.onopen = () => set({ linked: true })
  live.onerror = () => {
    set({ linked: false })
    // Browsers retry a dropped connection themselves, but give up after an error page.
    if (live?.readyState === EventSource.CLOSED) { clearTimeout(again); again = setTimeout(openLive, 5000) }
  }
  on<Home>('home', (home) => set({ home }))
  on<Status>('status', (status) => set({ status }))
  on<{ all: boolean; changed: Entities[string][]; gone: string[] }>('states', ({ all, changed, gone }) => {
    if (all) { reported = {}; [...hopes.keys()].forEach(forget) }
    reported = { ...reported }
    for (const e of changed) { reported[e.id] = e; forget(e.id) }
    for (const id of gone) delete reported[id]
    show()
  })
}

/** Opens the demo or the real home. The two never share anything. */
export function enter(space?: Space) {
  if (get().space === space) return
  demo?.stop(); demo = undefined
  live?.close(); live = undefined; clearTimeout(again)
  ;[...hopes.keys()].forEach(forget); reported = {}
  set({ space, home: undefined, entities: {}, status: undefined, linked: true, note: undefined })
  if (space === 'demo') {
    const home = sampleHome()
    demo = new Demo((e) => { reported = e; show() })
    demo.use(entitiesOf(home)); set({ home })
  } else if (space === 'home') openLive()
}

/** Shows a change while a slider is still being dragged. */
export function preview(id: string, action: Action) { clearTimeout(hopes.get(id)?.timer); hopes.set(id, { actions: [action] }); show() }

export async function act(id: string, action: Action) {
  if (demo) { forget(id); return demo.act(id, action) }
  const hope = { actions: [action], timer: setTimeout(() => { if (hopes.get(id) === hope) { hopes.delete(id); show() } }, HOPE_MS) }
  forget(id); hopes.set(id, hope); show()
  try { await request('POST', 'act', { entity: id, action }) } catch (e) { if (hopes.get(id) === hope) { forget(id); show() } complain(e) }
}

let saving: Promise<unknown> = Promise.resolve()
export function saveHome(home: Home) {
  set({ home })
  if (demo) { demo.use(entitiesOf(home)); return }
  // One at a time, so an older save never lands on top of a newer one.
  saving = saving.then(() => request('PUT', 'home', home)).catch(complain)
}

if (import.meta.hot) import.meta.hot.accept(() => location.reload())
