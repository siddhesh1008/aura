/** Tasks, reminders and notes. They are saved in Aura itself and don't need Home Assistant. */

export interface Task { id: string; text: string; done: boolean }
/** `at` is the time on the wall, such as "2026-12-28T18:00", so it means the same on every screen at home. */
export interface Reminder { id: string; text: string; at: string }
export interface Memo { id: string; text: string; edited: number }
export interface Day { tasks: Task[]; reminders: Reminder[]; notes: Memo[] }
export type List = keyof Day

/** One change at a time, so two screens never overwrite each other's lists. */
export type Edit = { [L in List]: { list: L; put: Day[L][number]; index?: number } }[List] | { list: List; drop: string }

export const LINE_MAX = 300, NOTE_MAX = 10_000, LIST_MAX = 500
export const NO_DAY: Day = { tasks: [], reminders: [], notes: [] }
// Browsers only offer randomUUID over HTTPS, and most homes open Aura over HTTP.
export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v)
const line = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) && !Number.isNaN(Date.parse(v))

const READ: Record<List, (d: any) => any> = {
  tasks: (d) => (isId(d?.id) && line(d.text, LINE_MAX) ? { id: d.id, text: d.text.trim(), done: d.done === true } : undefined),
  reminders: (d) => (isId(d?.id) && line(d.text, LINE_MAX) && isTime(d.at) ? { id: d.id, text: d.text.trim(), at: d.at } : undefined),
  notes: (d) => (isId(d?.id) && line(d.text, NOTE_MAX) && Number.isFinite(d.edited) ? { id: d.id, text: d.text, edited: d.edited } : undefined),
}
const LISTS = Object.keys(READ) as List[]

export function readDay(data: any): Day {
  return Object.fromEntries(LISTS.map((l) => [l, Array.isArray(data?.[l]) ? data[l].map(READ[l]).filter(Boolean) : []])) as unknown as Day
}

export function readEdit(data: any): Edit | undefined {
  if (!LISTS.includes(data?.list)) return
  const list = data.list as List
  if (isId(data.drop)) return { list, drop: data.drop }
  const put = READ[list](data.put)
  return put && ({ list, put, ...(Number.isInteger(data.index) && data.index >= 0 ? { index: data.index } : {}) } as Edit)
}

export function edited(day: Day, edit: Edit): Day {
  const items = day[edit.list] as { id: string }[]
  if ('drop' in edit) return { ...day, [edit.list]: items.filter((i) => i.id !== edit.drop) }
  const { put } = edit
  return { ...day, [edit.list]: items.some((i) => i.id === put.id) ? items.map((i) => (i.id === put.id ? put : i)) : items.toSpliced(edit.index ?? items.length, 0, put) }
}

const pad = (n: number) => String(n).padStart(2, '0')
export const wallTime = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
/** The next full hour, as a starting point for a new reminder. */
export const nextHour = (now: Date) => wallTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1))

export const clockText = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
/** "18:00" today, "Tomorrow, 18:00", or the date. */
export function whenText(at: string, now: Date): string {
  const d = new Date(at), midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((midnight(d) - midnight(now)) / 86_400_000), time = clockText(d)
  if (!days) return time
  if (days === 1) return `Tomorrow, ${time}`
  if (days === -1) return `Yesterday, ${time}`
  return `${d.toLocaleDateString([], days > 1 && days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })}, ${time}`
}
/** "in 48 min", for the next few hours. */
export function untilText(at: string, now: Date): string {
  const min = Math.ceil((Date.parse(at) - now.getTime()) / 60_000)
  if (min < 60) return `in ${min} min`
  if (min < 12 * 60) return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
  const when = whenText(at, now)
  return /^\d/.test(when) ? `at ${when}` : when.replace(/^Tomorrow/, 'tomorrow')
}
export const isDue = (r: Reminder, now: Date) => Date.parse(r.at) <= now.getTime()
export const byTime = (a: Reminder, b: Reminder) => a.at.localeCompare(b.at)
