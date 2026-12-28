import ICAL from 'ical.js'
import type { CalEvent } from '../src/calendar'

const EVENTS_MAX = 20_000, STEPS_MAX = 20_000

/** What the clocks in a time zone show at a moment, as if it were UTC. */
const wallIn = (zone: string, at: number) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((x) => [x.type, +x.value]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}
function moment(t: ICAL.Time, zone: string): string {
  if (t.isDate) return t.toString()
  if (t.zone && t.zone.tzid !== 'floating') return t.toJSDate().toISOString()
  // The file names a zone without explaining it. The usual names are known here too.
  if (zone) try {
    const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second)
    let at = wall
    for (let i = 0; i < 2; i++) at += wall - wallIn(zone, at)
    return new Date(at).toISOString()
  } catch { /* an unknown zone: keep the time as it is written */ }
  return t.toString()
}

/** Reads a calendar file, and writes out every repeat between two days. */
export function readIcs(text: string, from: Date, to: Date): { name: string; events: Omit<CalEvent, 'calendar'>[] } {
  const parsed = ICAL.parse(text) as any[], roots = (typeof parsed[0] === 'string' ? [parsed] : parsed).map((j) => new ICAL.Component(j))
  if (!roots.some((r) => r.name === 'vcalendar')) throw new Error('Not a calendar')
  const events: Omit<CalEvent, 'calendar'>[] = [], lo = from.getTime(), hi = to.getTime()
  for (const root of roots) {
    const all = root.getAllSubcomponents('vevent'), masters = new Map<string, ICAL.Component>(), changes = new Map<string, ICAL.Component[]>()
    const uid = (c: ICAL.Component) => String(c.getFirstPropertyValue('uid') ?? '')
    for (const c of all) if (!c.hasProperty('recurrence-id')) masters.set(uid(c) || `#${masters.size}`, c)
    for (const c of all) if (c.hasProperty('recurrence-id')) changes.set(uid(c), [...(changes.get(uid(c)) ?? []), c])
    const add = (e: ICAL.Event, startDate: ICAL.Time, endDate: ICAL.Time) => {
      if (String(e.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return
      const zone = String(e.component.getFirstProperty('dtstart')?.getParameter('tzid') ?? '')
      const start = moment(startDate, zone), end = moment(endDate, zone)
      if (Date.parse(start) < hi && Date.parse(end) >= lo && events.length < EVENTS_MAX) events.push({ id: `${e.uid}/${startDate}`, title: (e.summary || 'Busy').trim(), place: (e.location || '').trim(), start, end: end < start && end.length === start.length ? start : end })
    }
    const one = (c: ICAL.Component) => { const e = new ICAL.Event(c); if (e.startDate) add(e, e.startDate, e.endDate) }
    for (const [id, c] of masters) try {
      const own = changes.get(id) ?? [], e = new ICAL.Event(c, { exceptions: own })
      if (!e.startDate) continue
      if (!e.isRecurring()) { one(c); own.forEach(one); continue }
      const steps = e.iterator()
      for (let n = 0, next = steps.next(); next && n < STEPS_MAX && events.length < EVENTS_MAX; next = steps.next(), n++) {
        if (next.toJSDate().getTime() > hi) break
        const { item, startDate, endDate } = e.getOccurrenceDetails(next)
        add(item, startDate, endDate)
      }
    } catch { /* one unreadable event must not hide the others */ }
    // Outlook leaves out a series that began long ago, but keeps its changed days.
    for (const [id, own] of changes) if (!masters.has(id)) for (const c of own) try { one(c) } catch { /* as above */ }
  }
  return { name: String(roots.find((r) => r.name === 'vcalendar')!.getFirstPropertyValue('x-wr-calname') ?? '').trim(), events }
}
