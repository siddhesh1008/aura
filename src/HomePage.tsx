import { mdiSnowflake, mdiWeatherCloudy, mdiWeatherFog, mdiWeatherLightning, mdiWeatherNight, mdiWeatherPartlyCloudy, mdiWeatherPouring, mdiWeatherSunny } from '@mdi/js'
import { useEffect, useState } from 'react'
import { addDays, allDay, dayKey, eventsOn, inOrder, type CalEvent } from './calendar'
import { CalendarPanel } from './CalendarPanel'
import { allLights, Icon, LightsButton, useOffline } from './Controls'
import { byTime, isDue, untilText, whenText, type Day as Plans } from './day'
import { useDesigner } from './designer'
import { isOn, missing, skyOf, summary } from './entities'
import { dayOf, fromToday, greeting } from './forecast'
import type { HomeRoom } from './home'
import { Notes, Reminders, Tasks } from './Lists'
import { TEMPLATES } from './model'
import type { Day } from './outside'
import { toMention } from './printer'
import { PrintLine } from './PrinterPage'
import { RoomCanvas, useMood } from './RoomCanvas'
import { useAura, useEvents } from './store'
import { SKIES, type Sky } from './weather'
import { WeatherDialog } from './WeatherDialog'

export function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000 * 5); return () => clearInterval(t) }, [])
  return now
}

/** The day as a ruler: a tick for every quarter of an hour, a mark for each reminder, and a bar for each event. */
function Ruler({ now, reminders, events }: { now: Date; reminders: Plans['reminders']; events: CalEvent[] }) {
  const calendars = useAura((s) => s.calendars?.list), at = (d: Date) => (d.getHours() * 60 + d.getMinutes()) / 1440, here = at(now), midnight = addDays(now, 0), tomorrow = addDays(now, 1)
  const marks = reminders.map((r) => new Date(r.at)).filter((d) => dayKey(d) === dayKey(now))
  const bars = eventsOn(events, now).filter((e) => !allDay(e)).map((e) => ({ id: e.id, colour: calendars?.find((c) => c.id === e.calendar)?.colour, from: new Date(e.start) < midnight ? 0 : at(new Date(e.start)), to: new Date(e.end) >= tomorrow ? 1 : at(new Date(e.end)) }))
  return (
    <div className="ruler" aria-hidden="true">
      <div className="ticks">
        {Array.from({ length: 96 }, (_, i) => <i key={i} data-past={i / 96 <= here} data-hour={i % 4 === 0} />)}
        {marks.map((d, i) => <s key={i} style={{ left: `${at(d) * 100}%` }} />)}
        <b style={{ left: `${here * 100}%` }} />
      </div>
      <div className="bars">{bars.map((b) => <i key={b.id} data-colour={b.colour} style={{ left: `${b.from * 100}%`, width: `${(b.to - b.from) * 100}%` }} />)}</div>
      <p className="num">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{String(h).padStart(2, '0')}</span>)}</p>
    </div>
  )
}

/** Something overdue comes first, then whatever is next: a reminder or an event. */
function nextUp(now: Date, reminders: Plans['reminders'], events: CalEvent[]) {
  const first = reminders.toSorted(byTime)[0]
  if (first && isDue(first, now)) return { due: true, text: first.text, when: whenText(first.at, now) }
  const coming = events.filter((e) => !allDay(e) && new Date(e.start) > now).sort(inOrder)[0]
  const next = coming && (!first || Date.parse(coming.start) <= Date.parse(first.at)) ? { text: coming.title, at: coming.start } : first
  return next && { due: false, text: next.text, when: untilText(next.at, now) }
}

function Now({ now, plans }: { now: Date; plans: Plans }) {
  const parts = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).formatToParts(now)
  const half = parts.find((p) => p.type === 'dayPeriod')?.value
  const clock = parts.filter((p) => p.type !== 'dayPeriod' && p.value.trim())
  const events = useEvents(dayKey(now), dayKey(addDays(now, 7))), next = nextUp(now, plans.reminders, events), printer = toMention(useAura((s) => s.printers) ?? [], now), left = plans.tasks.filter((t) => !t.done).length
  return (
    <section className="panel now" aria-label="Now">
      <header><h1>{greeting(now)}</h1><span>{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}</span></header>
      <time className="num">{clock.map((p, i) => p.type === 'literal' ? <i key={i}>{p.value.trim()}</i> : p.value)}{half && <small>{half}</small>}</time>
      <p className="next">{next ? <><b className={next.due ? 'late' : undefined}>{next.due ? 'Due' : 'Next'}</b> <span>{next.text}</span> <small>{next.when}</small></> : <span>{left ? `${left} ${left === 1 ? 'task' : 'tasks'} left` : 'Nothing planned'}</span>}</p>
      {printer && <PrintLine printer={printer} />}
      <Ruler now={now} reminders={plans.reminders} events={events} />
    </section>
  )
}

const SIGNS: Record<Sky, string> = { sunny: mdiWeatherSunny, night: mdiWeatherNight, partly: mdiWeatherPartlyCloudy, cloudy: mdiWeatherCloudy, fog: mdiWeatherFog, rain: mdiWeatherPouring, storm: mdiWeatherLightning, snow: mdiSnowflake }
const whole = (n: number | null | undefined) => (typeof n === 'number' ? `${Math.round(n)}°` : '')

/** The forecast, with a bar for each day that shows how its temperatures sit within the week. */
function Days({ days }: { days: Day[] }) {
  const all = days.flatMap((d) => [d.high, d.low]).filter((n) => n !== null), top = Math.max(...all), low = Math.min(...all), span = Math.max(1, top - low)
  return (
    <ol className="days">
      {days.map((d) => {
        const day = dayOf(d.date), sky = skyOf(d.condition, 'day') ?? 'cloudy'
        return (
          <li key={d.date}>
            <span aria-label={day.toLocaleDateString([], { weekday: 'long' })}>{day.toLocaleDateString([], { weekday: 'short' })}</span>
            <Icon path={SIGNS[sky]} /><span className="sr">{SKIES[sky].name}</span>
            <small className="num">{whole(d.low)}</small>
            <i aria-hidden="true">{d.high !== null && d.low !== null && <s style={{ left: `${((d.low - low) / span) * 100}%`, right: `${((top - d.high) / span) * 100}%` }} />}</i>
            <span className="num">{whole(d.high)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Weather({ now }: { now: Date }) {
  const weather = useAura((s) => s.weather), mood = useMood(), [open, setOpen] = useState(false), { place, now: out, error } = weather ?? {}
  // The key keeps it open while the panel around it changes.
  const dialog = open && <WeatherDialog key="dialog" onClose={() => setOpen(false)} />
  if (!place || !out) return (
    <section className="panel weather" aria-labelledby="weather">
      <header><h2 id="weather">Weather</h2>{place && <button className="text" onClick={() => setOpen(true)}>{place.name.split(',')[0]}</button>}</header>
      {place ? <p className="hint">{error || 'Getting the weather.'}</p> : weather && <div className="choose"><p><b>See what it’s like outside</b><small>Today, the days ahead, and the view from your rooms’ windows.</small></p><button className="primary" onClick={() => setOpen(true)}>Choose your town</button></div>}
      {dialog}
    </section>
  )
  const { today, next } = fromToday(out.days, now), sky = skyOf(out.condition, mood) ?? 'cloudy'
  const facts = [
    today && today.high !== null && ['High', whole(today.high)], today && today.low !== null && ['Low', whole(today.low)],
    out.humidity !== null && ['Humidity', `${Math.round(out.humidity)}%`], out.wind !== null && ['Wind', `${Math.round(out.wind)} km/h`],
  ].filter((f) => !!f) as [string, string][]
  return (
    <section className="panel weather" aria-labelledby="weather">
      <header><h2 id="weather">Weather</h2><span>{SKIES[sky].name}</span><button className="text" title="Change the town" onClick={() => setOpen(true)}>{place.name.split(',')[0]}</button></header>
      <div className="outside"><Icon path={SIGNS[sky]} /><p className="num">{whole(out.temperature)}</p><dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl></div>
      {!!next.length && <Days days={next.slice(0, 5)} />}
      {dialog}
    </section>
  )
}

/** Stands in until the first room arrives. */
const BARE: HomeRoom = { id: 'bare', ...TEMPLATES['Empty room']() }

function FirstRoom() {
  const { found, link } = useDesigner()
  return (
    <div className="first">
      <p><b>Add your first room</b><small>{found === false ? 'Room Designer isn’t running. Start it, or set its address in Setup.' : 'Design it in Room Designer, then choose Add to Aura.'}</small></p>
      {found === false ? <a className="button primary" href="#/home/setup">Open Setup</a> : <a className="button primary" href={link} target="_blank" rel="noreferrer">Add a room</a>}
    </div>
  )
}

function YourHome({ rooms }: { rooms: HomeRoom[] }) {
  const entities = useAura((s) => s.entities), offline = useOffline(), mood = useMood(), [chosen, setChosen] = useState('')
  const room = rooms.find((r) => r.id === chosen) ?? rooms[0]
  const lights = allLights(rooms), on = lights.filter((id) => isOn(entities[id])).length, known = lights.some((id) => !missing(entities[id]))
  const all = !rooms.length ? '' : !lights.length ? 'No lights connected yet' : !known ? (offline ? 'Waiting for Home Assistant' : 'Lights unavailable') : on ? `${on} ${on === 1 ? 'light' : 'lights'} on` : 'All lights are off'
  return (
    <section className="panel yours" aria-labelledby="yours">
      <header><h2 id="yours">Home</h2><span>{all}</span><LightsButton rooms={rooms} label="whole home" /></header>
      {room ? <a className="look" href={`#/rooms/${room.id}`} aria-label={`Open ${room.room.name}`}><RoomCanvas key={room.id} room={room} mood={mood} pad={0.06} shadows={6} /></a> : <div className="look"><RoomCanvas room={BARE} mood={mood} pad={0.06} shadows={6} /></div>}
      {room ? (
        <footer>
          <p><b>{room.room.name}</b><small>{summary(room.items, entities) || 'Nothing connected yet'}</small></p>
          {rooms.length > 1 && <div className="pick" role="group" aria-label="Room to show">{rooms.map((r) => <button key={r.id} aria-pressed={r === room} aria-label={r.room.name} title={r.room.name} onClick={() => setChosen(r.id)} />)}</div>}
          <LightsButton rooms={[room]} label={room.room.name} />
        </footer>
      ) : <FirstRoom />}
    </section>
  )
}

export function HomePage({ rooms, plans }: { rooms: HomeRoom[]; plans: Plans }) {
  const now = useNow()
  return (
    <main className="home">
      <Now now={now} plans={plans} /><Weather now={now} /><CalendarPanel now={now} />
      <Tasks tasks={plans.tasks} /><Reminders reminders={plans.reminders} now={now} /><Notes notes={plans.notes} />
      <YourHome rooms={rooms} />
    </main>
  )
}
