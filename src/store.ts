import { useEffect, useState } from 'react'
import { create } from 'zustand'
import type { Calendars, CalEvent } from './calendar'
import { edited, type Day, type Edit } from './day'
import type { Home } from './home'
import type { PanelAction, PanelSet } from './panels'
import { applied, type Action, type Entities, type Status, type WeatherNow } from './protocol'

/** How long to show what a tap should do before believing Home Assistant's own state again. */
const HOPE_MS = 4000

interface State {
  home?: Home
  day?: Day
  calendars?: Calendars
  /** What the rooms show: reported states, with recent taps on top. */
  entities: Entities
  status?: Status
  weather?: WeatherNow
  /** Nanoleaf panels, with recent taps on top. */
  panels?: PanelSet[]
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
  try { res = await fetch(`/api/${path}`, { method, keepalive: path === 'day', ...(data === undefined ? {} : { body: JSON.stringify(data), headers: { 'content-type': 'application/json' } }) }) } catch { throw new Error('Aura’s server can’t be reached. Check that it’s running.') }
  const answer = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) throw new Error(answer.error ?? 'Something went wrong. Please try again.')
  return answer
}

let live: EventSource | undefined
let again: ReturnType<typeof setTimeout> | undefined

/** Follows the home on Aura's server for as long as the page is open. */
export function openLive() {
  if (live && live.readyState !== EventSource.CLOSED) return
  live = new EventSource('/api/live')
  const on = <T,>(name: string, use: (data: T) => void) => live!.addEventListener(name, (e) => use(JSON.parse((e as MessageEvent).data)))
  live.onopen = () => set({ linked: true })
  live.onerror = () => {
    set({ linked: false })
    // Browsers retry a dropped connection themselves, but give up after an error page.
    if (live?.readyState === EventSource.CLOSED) { clearTimeout(again); again = setTimeout(openLive, 5000) }
  }
  on<Home>('home', (home) => set({ home }))
  on<Told>('day', (day) => { told = day; showDay() })
  on<Calendars>('calendars', (calendars) => set({ calendars }))
  on<WeatherNow>('weather', (weather) => set({ weather }))
  on<PanelSet[]>('panels', (panels) => { walls = panels; showPanels() })
  on<Status>('status', (status) => set({ status }))
  on<{ all: boolean; changed: Entities[string][]; gone: string[] }>('states', ({ all, changed, gone }) => {
    if (all) { reported = {}; [...hopes.keys()].forEach(forget) }
    reported = { ...reported }
    for (const e of changed) { reported[e.id] = e; forget(e.id) }
    for (const id of gone) delete reported[id]
    show()
  })
}

/** Shows a change while a slider is still being dragged. */
export function preview(id: string, action: Action) { clearTimeout(hopes.get(id)?.timer); hopes.set(id, { actions: [action] }); show() }

export async function act(id: string, action: Action) {
  const hope = { actions: [action], timer: setTimeout(() => { if (hopes.get(id) === hope) { hopes.delete(id); show() } }, HOPE_MS) }
  forget(id); hopes.set(id, hope); show()
  try { await request('POST', 'act', { entity: id, action }) } catch (e) { if (hopes.get(id) === hope) { forget(id); show() } complain(e) }
}

let walls: PanelSet[] | undefined
const wishes = new Map<string, { change: Partial<PanelSet>; timer?: ReturnType<typeof setTimeout> }>()
const showPanels = () => set({ panels: walls?.map((w) => ({ ...w, ...wishes.get(w.id)?.change })) })
const changeOf = (id: string, a: PanelAction): Partial<PanelSet> => {
  if (a.do === 'power') return { on: a.on }
  if (a.do === 'brightness') return { brightness: a.pct }
  const scene = walls?.find((w) => w.id === id)?.scenes.find((s) => s.name === a.name)
  return { on: true, scene: a.name, ...(scene?.moves && scene.colours.length ? { look: { kind: 'moving', colours: scene.colours } } : {}) }
}
/** Shows a change to the panels at once. What they really did takes over when it ends. */
export function previewPanels(id: string, a: PanelAction) { clearTimeout(wishes.get(id)?.timer); wishes.set(id, { change: { ...wishes.get(id)?.change, ...changeOf(id, a) } }); showPanels() }
export async function panelAct(id: string, a: PanelAction) {
  previewPanels(id, a)
  const wish = wishes.get(id)!, end = () => { if (wishes.get(id) === wish) { clearTimeout(wish.timer); wishes.delete(id); showPanels() } }
  // The server reads the panels again shortly after a change.
  try { await request('POST', 'panels/act', { id, action: a }); wish.timer = setTimeout(end, 1200) } catch (e) { end(); complain(e) }
}
export const changePanels = (id: string, change: { name?: string; spin?: number }) => request('POST', 'panels/change', { id, ...change }).catch(complain)

type Told = Day & { rev: number }
let told: Told | undefined, doing: Edit[] = [], sending: Promise<unknown> = Promise.resolve()
const showDay = () => { if (told) set({ day: doing.reduce<Day>(edited, told) }) }
/** Shows a change at once, and saves it. Changes go one at a time and in order. */
export function editDay(edit: Edit) {
  doing = [...doing, edit]; showDay()
  sending = sending.then(async () => {
    try { const next = await request<Told>('POST', 'day', edit); if (!told || next.rev > told.rev) told = next } catch (e) { complain(e) }
    doing = doing.filter((x) => x !== edit); showDay()
  })
}

/** The events between two days. They are asked for again whenever a calendar changes. */
export function useEvents(from: string, to: string): CalEvent[] {
  const calendars = useAura((s) => s.calendars), [events, setEvents] = useState<CalEvent[]>([])
  useEffect(() => {
    if (!calendars?.list.length) return setEvents([])
    let over = false
    request<CalEvent[]>('GET', `events?from=${from}&to=${to}`).then((e) => { if (!over) setEvents(e) }, () => { /* the next change asks again */ })
    return () => { over = true }
  }, [calendars, from, to])
  return events
}

let saving: Promise<unknown> = Promise.resolve()
export function saveHome(home: Home) {
  set({ home })
  // One at a time, so an older save never lands on top of a newer one.
  saving = saving.then(() => request('PUT', 'home', home)).catch(complain)
}

if (import.meta.hot) import.meta.hot.accept(() => location.reload())
