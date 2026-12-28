import { mdiSnowflake, mdiWeatherCloudy, mdiWeatherFog, mdiWeatherLightning, mdiWeatherNight, mdiWeatherPartlyCloudy, mdiWeatherPouring, mdiWeatherSunny } from '@mdi/js'
import { useEffect, useState } from 'react'
import { allLights, Icon, LightsButton, useOffline } from './Controls'
import { byTime, isDue, untilText, whenText, type Day as Plans } from './day'
import { useDesigner } from './designer'
import { degrees, isOn, missing, skyOf, summary } from './entities'
import { dayOf, fromToday, greeting, type Day } from './forecast'
import type { HomeRoom } from './home'
import { Notes, Reminders, Tasks } from './Lists'
import { TEMPLATES } from './model'
import { RoomCanvas, useMood } from './RoomCanvas'
import { useAura } from './store'
import { SKIES, type Sky } from './weather'

export function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000 * 5); return () => clearInterval(t) }, [])
  return now
}

/** The day as a ruler: a tick for every quarter of an hour, and a mark for each of today's reminders. */
function Ruler({ now, reminders }: { now: Date; reminders: Plans['reminders'] }) {
  const at = (d: Date) => (d.getHours() * 60 + d.getMinutes()) / 1440, here = at(now)
  const marks = reminders.map((r) => new Date(r.at)).filter((d) => d.toDateString() === now.toDateString())
  return (
    <div className="ruler" aria-hidden="true">
      <div className="ticks">
        {Array.from({ length: 96 }, (_, i) => <i key={i} data-past={i / 96 <= here} data-hour={i % 4 === 0} />)}
        {marks.map((d, i) => <s key={i} style={{ left: `${at(d) * 100}%` }} />)}
        <b style={{ left: `${here * 100}%` }} />
      </div>
      <p className="num">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{String(h).padStart(2, '0')}</span>)}</p>
    </div>
  )
}

function Now({ now, plans }: { now: Date; plans: Plans }) {
  const parts = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).formatToParts(now)
  const half = parts.find((p) => p.type === 'dayPeriod')?.value
  const clock = parts.filter((p) => p.type !== 'dayPeriod' && p.value.trim())
  const next = plans.reminders.toSorted(byTime)[0], left = plans.tasks.filter((t) => !t.done).length
  return (
    <section className="panel now" aria-label="Now">
      <header><h1>{greeting(now)}</h1><span>{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span></header>
      <time className="num">{clock.map((p, i) => p.type === 'literal' ? <i key={i}>{p.value.trim()}</i> : p.value)}{half && <small>{half}</small>}</time>
      <p className="next">{next ? <><b className={isDue(next, now) ? 'late' : undefined}>{isDue(next, now) ? 'Due' : 'Next'}</b> <span>{next.text}</span> <small>{isDue(next, now) ? whenText(next.at, now) : untilText(next.at, now)}</small></> : <span>{left ? `${left} ${left === 1 ? 'task' : 'tasks'} left` : 'Nothing planned'}</span>}</p>
      <Ruler now={now} reminders={plans.reminders} />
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
        const day = dayOf(d.date), sky = skyOf({ id: '', name: '', state: d.condition, attrs: {} }, 'day') ?? 'cloudy'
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
  const forecast = useAura((s) => s.forecast), e = useAura((s) => s.entities[s.forecast?.id ?? '']), status = useAura((s) => s.status), mood = useMood()
  if (!e || missing(e)) return (
    <section className="panel weather" aria-labelledby="weather">
      <header><h2 id="weather">Weather</h2></header>
      <p className="hint">{!status?.configured ? <>The weather and your lights come from Home Assistant. <a href="#/home/setup">Connect it in Setup</a></> : !status.online ? 'Waiting for Home Assistant.' : e ? 'The weather isn’t available right now.' : 'Home Assistant has no weather yet. Add a weather service there and it shows up here.'}</p>
    </section>
  )
  const { today, next } = fromToday(forecast!.days, now), { humidity, wind_speed: wind, wind_speed_unit: unit } = e.attrs, sky = skyOf(e, mood) ?? 'cloudy'
  const facts = [
    today && today.high !== null && ['High', whole(today.high)], today && today.low !== null && ['Low', whole(today.low)],
    typeof humidity === 'number' && ['Humidity', `${Math.round(humidity)}%`], typeof wind === 'number' && ['Wind', `${Math.round(wind)} ${typeof unit === 'string' ? unit : ''}`.trim()],
  ].filter((f) => !!f) as [string, string][]
  return (
    <section className="panel weather" aria-labelledby="weather">
      <header><h2 id="weather">Weather</h2><span>{SKIES[sky].name}</span></header>
      <div className="outside"><Icon path={SIGNS[sky]} /><p className="num">{degrees(e.attrs.temperature)}</p><dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl></div>
      {!!next.length && <Days days={next.slice(0, 4)} />}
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
        <ul className="lines">
          {rooms.map((r) => <li key={r.id}><button className="memo" aria-pressed={r === room} onClick={() => setChosen(r.id)}><b>{r.room.name}</b><small>{summary(r.items, entities) || 'Nothing connected yet'}</small></button><LightsButton rooms={[r]} label={r.room.name} /></li>)}
        </ul>
      ) : <FirstRoom />}
    </section>
  )
}

export function HomePage({ rooms, plans }: { rooms: HomeRoom[]; plans: Plans }) {
  const now = useNow()
  return (
    <main className="home">
      <Now now={now} plans={plans} /><Weather now={now} />
      <Tasks tasks={plans.tasks} /><Reminders reminders={plans.reminders} now={now} /><Notes notes={plans.notes} />
      <YourHome rooms={rooms} />
    </main>
  )
}
