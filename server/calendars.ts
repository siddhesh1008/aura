import { randomUUID } from 'node:crypto'
import { addDays, CALENDARS_MAX, isColour, NAME_MAX, type Calendar, type Calendars, type CalEvent, type Colour } from '../src/calendar'
import { readIcs } from './ics'

const SIZE_MAX = 20_000_000, EVERY = 15 * 60_000, SOONEST = 20_000
interface Saved { id: string; name: string; colour: Colour; url: string }
interface Feed extends Saved { read: number | null; error: string; events: CalEvent[]; reading?: Promise<void> }
export class CalendarProblem extends Error { constructor(readonly code: number, message: string) { super(message) } }

export function calendarUrl(input: unknown): string {
  const text = String(input ?? '').trim().replace(/^webcals?:\/\//i, 'https://')
  try { const url = new URL(text); if (/^https?:$/.test(url.protocol)) return url.href } catch { /* said below */ }
  throw new CalendarProblem(400, 'Paste the whole link. It starts with https:// or webcal://.')
}

async function fetchIcs(url: string): Promise<string> {
  let res: Response
  try { res = await fetch(url, { signal: AbortSignal.timeout(25_000), headers: { accept: 'text/calendar, */*;q=0.5', 'user-agent': 'Aura' } }) } catch { throw new CalendarProblem(502, 'Aura can’t reach that address. Check the link and your internet connection.') }
  if (!res.ok) {
    await res.body?.cancel()
    throw new CalendarProblem(502, res.status === 429 || res.status >= 500 ? 'The calendar’s server is busy. Aura will try again.' : new URL(url).hostname.endsWith('google.com') ? 'Google doesn’t accept that link. Copy the secret address in iCal format, not the public one.' : 'That link isn’t accepted. The calendar may no longer be shared.')
  }
  const parts: Buffer[] = []
  let size = 0
  try { for await (const part of res.body ?? []) { size += part.length; if (size > SIZE_MAX) break; parts.push(Buffer.from(part)) } } catch { throw new CalendarProblem(502, 'The connection broke while reading the calendar. Please try again.') }
  if (size > SIZE_MAX) throw new CalendarProblem(413, 'That calendar is too big for Aura.')
  const text = Buffer.concat(parts).toString().replace(/^\uFEFF/, '')
  if (/^\s*</.test(text)) throw new CalendarProblem(400, 'That link opens a web page, not a calendar. Look for the one that ends in .ics.')
  if (!/^\s*BEGIN:VCALENDAR/i.test(text)) throw new CalendarProblem(400, 'There is no calendar at that link.')
  return text
}

export function createCalendars(stored: unknown, save: (data: Saved[]) => void, changed: () => void) {
  const feeds: Feed[] = (Array.isArray(stored) ? stored : []).filter((c) => typeof c?.id === 'string' && typeof c.url === 'string').map(({ id, name, colour, url }) => ({ id, name: String(name), colour: isColour(colour) ? colour : 'blue', url, read: null, error: '', events: [] }))
  let rev = 0
  const update = () => { rev++; changed() }
  const store = () => { save(feeds.map(({ id, name, colour, url }) => ({ id, name, colour, url }))); update() }

  const read = async (feed: Pick<Feed, 'id' | 'url'>) => {
    const text = await fetchIcs(feed.url), now = new Date()
    try { const { name, events } = readIcs(text, addDays(now, -400), addDays(now, 800)); return { name, events: events.map((e) => ({ ...e, id: `${feed.id}/${e.id}`, calendar: feed.id })) } } catch { throw new CalendarProblem(400, 'Aura can’t read the calendar at that link.') }
  }
  const sync = (feed: Feed) => feed.reading ??= read(feed)
    .then(({ events }) => { feed.events = events; feed.read = Date.now(); feed.error = '' })
    // Keep showing what was read before.
    .catch((e) => { feed.error = e instanceof CalendarProblem ? e.message : 'Something went wrong reading this calendar.' })
    .finally(() => { feed.reading = undefined; if (feeds.includes(feed)) update() })
  const syncAll = () => Promise.all(feeds.map(sync))
  void syncAll()
  const timer = setInterval(() => void syncAll(), EVERY).unref()

  const find = (id: unknown) => { const f = feeds.find((x) => x.id === id); if (!f) throw new CalendarProblem(404, 'That calendar is no longer here.'); return f }
  const nameOf = (v: unknown) => String(v ?? '').trim().slice(0, NAME_MAX)
  const room = (url: string) => {
    if (feeds.length >= CALENDARS_MAX) throw new CalendarProblem(409, 'That’s as many calendars as Aura can hold. Remove one first.')
    if (feeds.some((f) => f.url === url)) throw new CalendarProblem(409, 'You’ve already added this calendar.')
  }
  return {
    close: () => clearInterval(timer),
    /** Never includes the links. */
    view: (): Calendars => ({ rev, list: feeds.map(({ id, name, colour, url, read, error }): Calendar => ({ id, name, colour, host: new URL(url).hostname, read, error })) }),
    events: (from: string, to: string): CalEvent[] => {
      // A day either way covers every time zone. The browser knows which day an event falls on for the person.
      const lo = Date.parse(from) - 86_400_000, hi = Date.parse(to) + 86_400_000
      if (!(lo < hi)) throw new CalendarProblem(400, 'Those days can’t be read.')
      return feeds.flatMap((f) => f.events.filter((e) => Date.parse(e.start) < hi && Date.parse(e.end) >= lo))
    },
    /** Reads the calendar first, so a wrong link is noticed while the person can still fix it. */
    add: async (data: any) => {
      const url = calendarUrl(data?.url), id = randomUUID()
      room(url)
      const { name, events } = await read({ id, url })
      room(url)
      feeds.push({ id, name: nameOf(data.name) || nameOf(name) || new URL(url).hostname, colour: isColour(data.colour) ? data.colour : 'blue', url, read: Date.now(), error: '', events })
      store()
    },
    change: (data: any) => { const f = find(data?.id); f.name = nameOf(data.name) || f.name; if (isColour(data.colour)) f.colour = data.colour; store() },
    remove: (data: any) => { feeds.splice(feeds.indexOf(find(data?.id)), 1); store() },
    refresh: () => Promise.all(feeds.filter((f) => f.error || !f.read || Date.now() - f.read > SOONEST).map(sync)),
  }
}
