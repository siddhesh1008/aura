import { mdiChevronLeft, mdiChevronRight } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { CalendarsDialog } from './CalendarsDialog'
import { addDays, allDay, dayKey, eventsOn, firstDay, monthGrid, type CalEvent } from './calendar'
import { Icon } from './Controls'
import { clockText } from './day'
import { useAura, useEvents } from './store'

const FIRST = firstDay()

function Agenda({ day, now, events }: { day: Date; now: Date; events: CalEvent[] }) {
  const calendars = useAura((s) => s.calendars!.list), today = dayKey(day) === dayKey(now), list = useRef<HTMLUListElement>(null)
  const past = (e: CalEvent) => !allDay(e) && new Date(e.end) < now, over = events.filter(past).length
  // A full day opens at what is still to come.
  useEffect(() => {
    const ul = list.current!, next = over ? ul.querySelector('[data-past=false][data-timed=true]') ?? ul.lastElementChild : null
    ul.scrollTop = today && next ? ul.scrollTop + next.getBoundingClientRect().top - ul.getBoundingClientRect().top : 0
  }, [dayKey(day), today, over, events.length])
  /** An event that began on an earlier day, or ends on a later one, only shows the part that matters here. */
  const time = (e: CalEvent) => {
    if (allDay(e)) return 'All day'
    const start = new Date(e.start), end = new Date(e.end), began = dayKey(start) < dayKey(day), goesOn = end > addDays(day, 1)
    if (began && goesOn) return 'All day'
    if (began) return `Until ${clockText(end)}`
    return e.start === e.end || goesOn ? clockText(start) : `${clockText(start)} to ${clockText(end)}`
  }
  return (
    <div className="agenda">
      <h3>{today ? 'Today' : day.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
      <ul className="lines" ref={list}>
        {events.map((e) => {
          const from = calendars.find((c) => c.id === e.calendar)
          return (
            <li key={e.id} data-colour={from?.colour} data-past={past(e)} data-timed={!allDay(e)}>
              <p><small className="num">{time(e)}</small><span>{e.title}</span>{e.place && <small className="place">{e.place}</small>}<span className="sr">{from?.name}</span></p>
            </li>
          )
        })}
        {!events.length && <li className="hint">Nothing planned{today ? ' today' : ''}.</li>}
      </ul>
    </div>
  )
}

export function CalendarPanel({ now }: { now: Date }) {
  const calendars = useAura((s) => s.calendars), [picked, setPicked] = useState<Date>(), [open, setOpen] = useState(false)
  const [shown, setShown] = useState<Date>(), month = shown ?? now, day = picked ?? now, days = monthGrid(month, FIRST)
  const events = useEvents(dayKey(days[0]), dayKey(addDays(days[41], 1))), none = !calendars?.list.length, broken = calendars?.list.some((c) => c.error)
  const go = (by: number) => { const to = new Date(month.getFullYear(), month.getMonth() + by, 1); setShown(to); setPicked(to.getMonth() === now.getMonth() && to.getFullYear() === now.getFullYear() ? undefined : to) }
  const home = () => { setShown(undefined); setPicked(undefined) }
  return (
    <section className="panel calendar" aria-labelledby="calendar">
      <header>
        <h2 id="calendar" aria-live="polite">{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</h2>
        {(shown || picked) && <button className="text" onClick={home}>Today</button>}
        <button className="text" onClick={() => setOpen(true)}>{none ? 'Add calendar' : 'Calendars'}{broken && <i className="alert" role="img" aria-label="One needs your attention" />}</button>
        <button className="icon" aria-label="Previous month" onClick={() => go(-1)}><Icon path={mdiChevronLeft} /></button>
        <button className="icon" aria-label="Next month" onClick={() => go(1)}><Icon path={mdiChevronRight} /></button>
      </header>
      <div className="month">
        <div className="grid">
          {days.slice(0, 7).map((d) => <small key={d.getDay()} aria-hidden="true">{d.toLocaleDateString([], { weekday: 'narrow' })}</small>)}
          {days.map((d) => {
            const on = eventsOn(events, d), colours = [...new Set(on.map((e) => calendars?.list.find((c) => c.id === e.calendar)?.colour))].slice(0, 4), key = dayKey(d)
            return (
              <button key={key} className="num" data-out={d.getMonth() !== month.getMonth()} aria-current={key === dayKey(now) ? 'date' : undefined} aria-pressed={key === dayKey(day)} onClick={() => setPicked(d)}
                aria-label={`${d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}${on.length ? `, ${on.length} ${on.length === 1 ? 'event' : 'events'}` : ''}`}>
                {d.getDate()}<span>{colours.map((c) => <i key={c} data-colour={c} />)}</span>
              </button>
            )
          })}
        </div>
        {none ? <div className="agenda empty"><p><b>Bring your calendars together</b><small>Google, Apple, Outlook and others. Personal and work, side by side.</small></p><button className="primary" disabled={!calendars} onClick={() => setOpen(true)}>Add a calendar</button></div> : <Agenda day={day} now={now} events={eventsOn(events, day)} />}
      </div>
      {open && <CalendarsDialog onClose={() => setOpen(false)} />}
    </section>
  )
}
