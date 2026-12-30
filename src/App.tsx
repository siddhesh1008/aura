import { mdiCog } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Arrival } from './Arrival'
import { isDue, NO_DAY } from './day'
import { Devices, Icon, LightsButton, useOffline } from './Controls'
import { isOn, missing, reading, summary } from './entities'
import type { HomeRoom } from './home'
import { HomePage } from './HomePage'
import { CATALOG, type Item } from './model'
import { PrinterPage } from './PrinterPage'
import { canSwitch, domainOf } from './protocol'
import { RoomCanvas, useMood } from './RoomCanvas'
import type { RoomView, Spot } from './scene/view'
import { Setup } from './Setup'
import { act, openLive, say, useAura } from './store'

const useHash = () => {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => { const on = () => setHash(location.hash); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on) }, [])
  return hash
}

function Banner() {
  const { linked, status, home } = useAura()
  if (!linked) return <p className="banner warn" role="status">Aura’s server can’t be reached. Trying again.</p>
  if (!status || !home || status.online) return null
  // The pages themselves say what connecting would add.
  if (!status.configured) return null
  const seen = status.lastSeen && new Date(status.lastSeen).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  return <p className="banner warn" role="status">{status.error || 'Connecting to Home Assistant.'}{seen && ` Showing how things were on ${seen}.`}</p>
}

function Overview({ rooms }: { rooms: HomeRoom[] }) {
  const entities = useAura((s) => s.entities), mood = useMood()
  return (
    <main className="overview">
      <header><h1>Rooms</h1><LightsButton rooms={rooms} label="whole home" /></header>
      <ul className="rooms">
        {rooms.map((r) => (
          <li key={r.id}>
            <a href={`#/rooms/${r.id}`} aria-label={`Open ${r.room.name}`}><RoomCanvas room={r} mood={mood} /></a>
            <div><p><b>{r.room.name}</b><small>{summary(r.items, entities)}</small></p><LightsButton rooms={[r]} label={r.room.name} /></div>
          </li>
        ))}
      </ul>
    </main>
  )
}

/** Things in the picture that can be tapped, and readings that sit on it. */
function Marks({ room, spots }: { room: HomeRoom; spots: Spot[] }) {
  const entities = useAura((s) => s.entities), offline = useOffline()
  const items = new Map(room.items.map((i) => [i.id, i]))
  const known = spots.map((s) => ({ s, item: items.get(s.id) as Item })).filter(({ item }) => item && entities[item.entity])
  return known.sort((a, b) => b.s.width * b.s.height - a.s.width * a.s.height).map(({ s, item }) => {
    const e = entities[item.entity], x = s.left + s.width / 2, y = s.top + s.height / 2
    if (CATALOG[item.type].emits && canSwitch(e.id)) {
      const w = Math.max(44, s.width), h = Math.max(44, s.height)
      return <button key={s.id} className="spot" disabled={offline || missing(e)} aria-pressed={isOn(e)} aria-label={e.name} title={e.name} style={{ left: x - w / 2, top: y - h / 2, width: w, height: h }} onClick={() => void act(e.id, { do: 'power', on: !isOn(e) })} />
    }
    const text = missing(e) ? '' : ['sensor', 'climate'].includes(domainOf(e.id)) ? reading(e) : item.type === 'door' && reading(e) === 'Open' ? 'Open' : ''
    return text ? <span key={s.id} className="reading" style={{ left: x, top: y }}>{text}</span> : null
  })
}

function RoomPage({ room }: { room: HomeRoom }) {
  const view = useRef<RoomView>(null), mood = useMood(), entities = useAura((s) => s.entities)
  const [spots, setSpots] = useState<Spot[]>([])
  const drag = useRef<{ x: number; y: number; az: number; el: number; moved: boolean } | null>(null)
  const down = (e: React.PointerEvent) => { if (view.current && e.isPrimary) { const { azimuth: az, elevation: el } = view.current.angle; drag.current = { x: e.clientX, y: e.clientY, az, el, moved: false } } }
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (!d || !e.isPrimary) return
      const dx = e.clientX - d.x, dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) < 8) return
      d.moved = true
      view.current?.setAngle(d.az - dx * 0.35, d.el + dy * 0.2)
    }
    // The click that ends a drag comes right after, and must not switch the lamp under the finger.
    const up = () => { const d = drag.current; if (d) setTimeout(() => { if (drag.current === d) drag.current = null }) }
    const cancel = () => { drag.current = null }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel)
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel) }
  }, [])
  const turn = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: [15, 0], ArrowRight: [-15, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key]
    if (by && view.current) { e.preventDefault(); const { azimuth, elevation } = view.current.angle; view.current.setAngle(azimuth + by[0], elevation + by[1]) }
  }
  return (
    <main className="room">
      <div className="stage" role="group" tabIndex={0} aria-label={`${room.room.name}. Use the arrow keys to turn it.`} onKeyDown={turn} onPointerDown={down} onClickCapture={(e) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault() } }}>
        <RoomCanvas room={room} mood={mood} pad={0.25} shadows={6} view={view} onMove={setSpots} />
        <Marks room={room} spots={spots} />
      </div>
      <aside>
        <header><p><b>{room.room.name}</b><small>{summary(room.items, entities)}</small></p><LightsButton rooms={[room]} label={room.room.name} /></header>
        <Devices room={room} />
      </aside>
    </main>
  )
}

function Note() {
  const note = useAura((s) => s.note), clear = () => useAura.setState({ note: undefined })
  useEffect(() => { if (!note) return; const t = setTimeout(clear, note.bad || note.undo ? 9000 : 5000); return () => clearTimeout(t) }, [note])
  return <div className="note-area" role="status">{note && <p className={note.bad ? 'note bad' : 'note'}><span>{note.text}</span>{note.undo && <button onClick={() => { note.undo!(); clear() }}>Undo</button>}<button onClick={clear}>Close</button></p>}</div>
}

/** Speaks up when a reminder's time comes, on whichever page is open. */
function useAlerts() {
  useEffect(() => {
    let last = new Date()
    const t = setInterval(() => {
      const now = new Date(), due = useAura.getState().day?.reminders.filter((r) => isDue(r, now) && !isDue(r, last)) ?? []
      last = now
      if (due.length) say(`Reminder: ${due.map((r) => r.text).join(', ')}`)
    }, 5000)
    return () => clearInterval(t)
  }, [])
}

export function App() {
  const hash = useHash(), [path, result = ''] = hash.replace(/^#\/?/, '').split('?'), [first, page = ''] = path.split('/')
  const arriving = first === 'add'
  const { home, day, linked, printers } = useAura()
  const room = useMemo(() => arriving ? undefined : home?.rooms.find((r) => r.id === page), [home, page, arriving])

  useEffect(openLive, [])
  useAlerts()
  useEffect(() => {
    if (!result) useAura.setState({ note: undefined })
    document.querySelector('nav div [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [path])

  const inRooms = first === 'rooms' || !!room, inPrinters = first === 'printers', setup = !arriving && (page === 'setup' || (inRooms && home && !home.rooms.length))
  return (
    <div className="app">
      <nav aria-label="Pages">
        <a className="brand" href="#/home" aria-label="Aura, home">Aura</a>
        <div>
          <a href="#/home" aria-current={!inRooms && !inPrinters && !setup && !arriving ? 'page' : undefined}>Today</a>
          {!!home?.rooms.length && <a href="#/rooms" aria-current={inRooms && !room && !setup ? 'page' : undefined}>Rooms</a>}
          {inRooms && home?.rooms.map((r) => <a key={r.id} href={`#/rooms/${r.id}`} aria-current={r === room ? 'page' : undefined}>{r.room.name}</a>)}
          {!!printers?.length && <a href="#/printers" aria-current={inPrinters ? 'page' : undefined}>{printers.length > 1 ? 'Printers' : 'Printer'}</a>}
        </div>
        <a className="icon" href="#/home/setup" aria-label="Setup" aria-current={setup ? 'page' : undefined}><Icon path={mdiCog} /></a>
      </nav>
      <Banner />
      {!home ? <main className="waiting">{linked && <p>Opening your home.</p>}</main> : arriving ? <Arrival data={page} /> : setup ? <Setup result={result} /> : room ? <RoomPage key={room.id} room={room} /> : inPrinters ? <PrinterPage /> : inRooms ? <Overview rooms={home.rooms} /> : <HomePage rooms={home.rooms} plans={day ?? NO_DAY} />}
      <Note />
    </div>
  )
}
