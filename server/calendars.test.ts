import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createApi } from './api'
import { calendarUrl } from './calendars'
import { readIcs } from './ics'

const open: Server[] = []
afterEach(() => { open.splice(0).forEach((s) => { s.closeAllConnections(); s.close() }) })
const listen = async (s: Server) => { await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); open.push(s); return `http://127.0.0.1:${(s.address() as AddressInfo).port}` }
const ics = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:test', ...lines, 'END:VCALENDAR'].join('\r\n')
const event = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']
const read = (text: string, from = '2026-12-01', to = '2027-01-31') => readIcs(text, new Date(from), new Date(to)).events.map(({ title, start, end }) => [title, start, end])

/** How Outlook describes a zone: with Windows' own name for it. */
const BERLIN = ['BEGIN:VTIMEZONE', 'TZID:W. Europe Standard Time', 'BEGIN:STANDARD', 'DTSTART:16010101T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10', 'END:STANDARD', 'BEGIN:DAYLIGHT', 'DTSTART:16010101T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3', 'END:DAYLIGHT', 'END:VTIMEZONE']

test('reads zones the way Outlook, Google and Apple write them', () => {
  const at = (zone: string, day = '20261228') => event('UID:a', 'SUMMARY:Review', `DTSTART;TZID=${zone}:${day}T100000`, `DTEND;TZID=${zone}:${day}T110000`)
  expect(read(ics(...BERLIN, ...at('W. Europe Standard Time')))).toEqual([['Review', '2026-12-28T09:00:00.000Z', '2026-12-28T10:00:00.000Z']])
  expect(read(ics(...BERLIN, ...at('W. Europe Standard Time', '20260701')), '2026-06-30', '2026-07-03')[0][1]).toBe('2026-07-01T08:00:00.000Z')
  expect(read(ics(...at('Asia/Kolkata')))[0][1]).toBe('2026-12-28T04:30:00.000Z')
  expect(read(ics(...event('UID:a', 'DTSTART:20261228T100000Z', 'DTEND:20261228T103000Z')))).toEqual([['Busy', '2026-12-28T10:00:00.000Z', '2026-12-28T10:30:00.000Z']])
  expect(read(ics(...event('UID:a', 'SUMMARY:Alarm', 'DTSTART:20261228T070000')))).toEqual([['Alarm', '2026-12-28T07:00:00', '2026-12-28T07:00:00']])
  expect(read(ics(...event('UID:a', 'SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270102')))).toEqual([['Trip', '2026-12-30', '2027-01-02']])
})

test('writes out repeats, with moved, cancelled and skipped days', () => {
  const series = event('UID:s', 'SUMMARY:Standup', 'DTSTART;TZID=W. Europe Standard Time:20200106T093000', 'DTEND;TZID=W. Europe Standard Time:20200106T094500', 'RRULE:FREQ=WEEKLY;BYDAY=MO', 'EXDATE;TZID=W. Europe Standard Time:20261214T093000')
  const moved = event('UID:s', 'SUMMARY:Standup, later', 'RECURRENCE-ID;TZID=W. Europe Standard Time:20261221T093000', 'DTSTART;TZID=W. Europe Standard Time:20261221T150000', 'DTEND;TZID=W. Europe Standard Time:20261221T151500')
  const off = event('UID:s', 'STATUS:CANCELLED', 'SUMMARY:Standup', 'RECURRENCE-ID;TZID=W. Europe Standard Time:20261228T093000', 'DTSTART;TZID=W. Europe Standard Time:20261228T093000', 'DTEND;TZID=W. Europe Standard Time:20261228T094500')
  expect(read(ics(...BERLIN, ...series, ...moved, ...off), '2026-12-05', '2027-01-06').map(([t, s]) => `${t} ${s}`)).toEqual(['Standup 2026-12-07T08:30:00.000Z', 'Standup, later 2026-12-21T14:00:00.000Z', 'Standup 2027-01-04T08:30:00.000Z'])
  // A changed day whose series is missing, and an event that makes no sense.
  expect(read(ics(...BERLIN, ...moved, ...event('UID:x', 'SUMMARY:Broken', 'DTSTART:nonsense')))).toHaveLength(1)
})

test('survives rules that never happen', () => {
  const t = Date.now()
  expect(read(ics(...event('UID:n', 'DTSTART:20260101T000000Z', 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30')))).toHaveLength(0)
  expect(read(ics(...event('UID:n', 'DTSTART:20000101T000000Z', 'RRULE:FREQ=SECONDLY')))).toHaveLength(0)
  expect(Date.now() - t).toBeLessThan(3000)
})

test('takes the links that calendars give out', () => {
  expect(calendarUrl(' webcal://p01-caldav.icloud.com/published/2/abc ')).toBe('https://p01-caldav.icloud.com/published/2/abc')
  for (const bad of ['', 'calendar.ics', 'file:///etc/passwd', 'javascript:alert(1)', null]) expect(() => calendarUrl(bad)).toThrow('Paste the whole link')
})

test('adds several calendars, keeps their links secret, and copes when one fails', async () => {
  let down = false
  const soon = new Date(Date.now() + 86_400_000).toISOString().replace(/[-:]|\.\d+/g, '')
  const web = await listen(createServer((req, res) => {
    if (down || req.url === '/gone') return res.writeHead(404).end()
    if (req.url === '/page') return res.end('<!doctype html><p>Sign in')
    res.end(ics(`X-WR-CALNAME:From ${req.url}`, ...event('UID:1', `SUMMARY:Lunch ${req.url}`, `DTSTART:${soon}`, `DTEND:${soon}`)))
  }))
  const dir = mkdtempSync(join(tmpdir(), 'aura-')), start = async () => {
    const url = await listen(createServer(createApi({ DATA_DIR: dir })))
    const ask = async (method: string, path: string, data?: unknown, origin = url) => { const r = await fetch(`${url}/api/${path}`, { method, headers: { origin }, ...(data ? { body: JSON.stringify(data) } : {}) }); return { status: r.status, data: await r.json() as any } }
    const live = async () => { const stop = new AbortController(), res = await fetch(`${url}/api/live`, { signal: stop.signal }); let text = ''; for await (const c of res.body!) { text += Buffer.from(c).toString(); if (text.includes('event: status')) break } stop.abort(); return { text, calendars: JSON.parse(text.match(/event: calendars\ndata: (.*)/)![1]) } }
    return { ask, live }
  }
  const { ask, live } = await start(), day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10), days = `events?from=${day(0)}&to=${day(3)}`
  expect((await ask('POST', 'calendars', { url: `${web}/secret-home`, colour: 'violet' })).status).toBe(200)
  expect((await ask('POST', 'calendars', { url: `${web}/secret-work`, name: 'Work' })).status).toBe(200)
  expect((await ask('POST', 'calendars', { url: `${web}/secret-work` })).data.error).toContain('already')
  expect((await ask('POST', 'calendars', { url: `${web}/page` })).data.error).toContain('web page')
  expect((await ask('POST', 'calendars', { url: `${web}/gone` })).data.error).toContain('isn’t accepted')
  expect((await ask('POST', 'calendars', { url: `${web}/other` }, 'http://evil.example')).status).toBe(403)
  const { text, calendars } = await live()
  expect(calendars.list.map((c: any) => [c.name, c.colour, c.error])).toEqual([['From /secret-home', 'violet', ''], ['Work', 'blue', '']])
  expect(text).not.toContain(`${web}/`)
  expect((await ask('GET', days)).data.map((e: any) => e.title)).toEqual(['Lunch /secret-home', 'Lunch /secret-work'])
  expect((await ask('GET', 'events?from=x&to=y')).status).toBe(400)
  expect(statSync(join(dir, 'calendars.json')).mode & 0o077).toBe(0)

  const [home, work] = calendars.list
  await ask('POST', 'calendars/change', { id: home.id, name: 'Family', colour: 'pink' })
  await ask('POST', 'calendars/remove', { id: work.id })
  expect(readFileSync(join(dir, 'calendars.json'), 'utf8')).not.toContain('secret-work')
  // After a restart it is read again, and a failure is said on the calendar itself.
  const again = await start()
  await vi.waitFor(async () => expect((await again.ask('GET', days)).data).toHaveLength(1))
  down = true
  const third = await start()
  await vi.waitFor(async () => expect((await third.live()).calendars.list[0]).toMatchObject({ name: 'Family', colour: 'pink', read: null, error: expect.stringContaining('isn’t accepted') }))
})
