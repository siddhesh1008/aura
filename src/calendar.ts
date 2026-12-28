/** Calendars are read from their private links. The links stay on the server: anyone who has one can read the calendar. */

export const COLOURS = ['blue', 'violet', 'orange', 'pink', 'yellow', 'green', 'red', 'grey'] as const
export type Colour = (typeof COLOURS)[number]
export const NAME_MAX = 60, CALENDARS_MAX = 20

export interface Calendar { id: string; name: string; colour: Colour; host: string; /** When it was last read, in milliseconds. */ read: number | null; error: string }
export interface Calendars { rev: number; list: Calendar[] }
/**
 * `start` and `end` are "2026-12-28" for whole days (the end is the day after the last one),
 * an exact moment ending in "Z", or a wall time without a zone.
 */
export interface CalEvent { id: string; calendar: string; title: string; place: string; start: string; end: string }

export const isColour = (v: unknown): v is Colour => COLOURS.includes(v as Colour)
export const allDay = (e: CalEvent) => e.start.length === 10

const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

export function isOn(e: CalEvent, day: Date): boolean {
  if (allDay(e)) { const key = dayKey(day); return e.start <= key && (key < e.end || key === e.start) }
  const from = addDays(day, 0).getTime(), to = addDays(day, 1).getTime(), start = Date.parse(e.start), end = Date.parse(e.end)
  return start < to && (end > from || (start === end && start >= from))
}
/** Whole days first, then by time. */
export const inOrder = (a: CalEvent, b: CalEvent) => +allDay(b) - +allDay(a) || Date.parse(a.start) - Date.parse(b.start) || a.title.localeCompare(b.title)
export const eventsOn = (events: CalEvent[], day: Date) => events.filter((e) => isOn(e, day)).sort(inOrder)

/** Six weeks that hold the month, starting on the first day of the week. 0 is Sunday. */
export function monthGrid(month: Date, first: number): Date[] {
  const start = new Date(month.getFullYear(), month.getMonth(), 1)
  return Array.from({ length: 42 }, (_, i) => addDays(start, i - ((start.getDay() - first + 7) % 7)))
}
/** Sunday, Monday or Saturday, depending on where the person lives. */
export function firstDay(locale = navigator.language): number {
  try { const l = new Intl.Locale(locale) as any; return ((l.getWeekInfo?.() ?? l.weekInfo).firstDay as number) % 7 } catch { return 1 }
}
