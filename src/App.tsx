import { mdiCog, mdiLightbulbGroupOff, mdiLightbulbGroup } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Arrival } from './Arrival'
import { Devices, Icon, useOffline } from './Controls'
import { degrees, isOn, lightsIn, missing, reading, summary } from './entities'
import type { HomeRoom } from './home'
import { CATALOG, type Item } from './model'
import { canSwitch, domainOf } from './protocol'
import { RoomCanvas, useMood } from './RoomCanvas'
import type { RoomView, Spot } from './scene/view'
import { Setup } from './Setup'
import { act, openLive, useAura } from './store'
import { SKIES, SKY_NAMES } from './weather'

const useHash = () => {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => { const on = () => setHash(location.hash); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on) }, [])
  return hash
}

function Banner({ setup }: { setup: boolean }) {
  const { linked, status, home } = useAura()
  if (!linked) return <p className="banner warn" role="status">Aura’s server can’t be reached. Trying again.</p>
  if (!status || !home || status.online) return null
  if (!status.configured) return setup ? null : <p className="banner warn"><span>Home Assistant isn’t connected</span><a href="#/home/setup">Connect</a></p>
  const seen = status.lastSeen && new Date(status.lastSeen).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  return <p className="banner warn" role="status">{status.error || 'Connecting to Home Assistant.'}{seen && ` Showing how things were on ${seen}.`}</p>
}

const allLights = (rooms: HomeRoom[]) => [...new Set(rooms.flatMap((r) => lightsIn(r.items)))]

function LightsButton({ rooms, label }: { rooms: HomeRoom[]; label: string }) {
  const entities = useAura((s) => s.entities), offline = useOffline()
  const lights = allLights(rooms).filter((id) => canSwitch(id) && !missing(entities[id])), on = lights.filter((id) => isOn(entities[id]))
  if (!lights.length) return null
  return <button className={`icon lights${on.length ? ' lit' : ''}`} disabled={offline} aria-label={on.length ? `Turn off the lights, ${label}` : `Turn on the lights, ${label}`} onClick={() => { for (const id of on.length ? on : lights) void act(id, { do: 'power', on: !on.length }) }}><Icon path={on.length ? mdiLightbulbGroup : mdiLightbulbGroupOff} /></button>
}

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 5000); return () => clearInterval(t) }, [])
  return <><time>{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time><span>{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span></>
}

function Overview({ rooms }: { rooms: HomeRoom[] }) {
  const entities = useAura((s) => s.entities), mood = useMood()
  const weather = rooms.map((r) => entities[r.room.weather ?? '']).find((e) => e && !missing(e)), sky = SKY_NAMES.find((s) => SKIES[s].states.includes(weather?.state ?? ''))
  const on = allLights(rooms).filter((id) => isOn(entities[id])).length
  return (
    <main className="overview">
      <header><div><Clock /></div><div className="now">{weather && <span>{[degrees(weather.attrs.temperature), sky && SKIES[sky].name].filter(Boolean).join(', ')}</span>}<span>{on ? `${on} ${on === 1 ? 'light' : 'lights'} on` : 'All lights off'}</span></div><LightsButton rooms={rooms} label="whole home" /></header>
      <ul className="rooms">
        {rooms.map((r) => (
          <li key={r.id}>
            <a href={`#/home/${r.id}`} aria-label={`Open ${r.room.name}`}><RoomCanvas room={r} mood={mood} /></a>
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

export function App() {
  const hash = useHash(), [path, result = ''] = hash.replace(/^#\/?/, '').split('?'), [first, page = ''] = path.split('/')
  const arriving = first === 'add'
  const { home, linked } = useAura(), mood = useMood()
  const room = useMemo(() => arriving ? undefined : home?.rooms.find((r) => r.id === page), [home, page, arriving])

  useEffect(openLive, [])
  useEffect(() => {
    if (!result) useAura.setState({ note: undefined })
    document.querySelector('nav div [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [page])
  useEffect(() => { document.documentElement.dataset.mood = mood }, [mood])

  const setup = !arriving && (page === 'setup' || (home && !home.rooms.length))
  return (
    <div className="app">
      <nav aria-label="Rooms">
        <a className="brand" href="#/home" aria-label="Aura, all rooms">Aura</a>
        <div>
          {!!home?.rooms.length && <a href="#/home" aria-current={!room && !setup && !arriving ? 'page' : undefined}>All rooms</a>}
          {home?.rooms.map((r) => <a key={r.id} href={`#/home/${r.id}`} aria-current={r === room ? 'page' : undefined}>{r.room.name}</a>)}
        </div>
        <a className="icon" href="#/home/setup" aria-label="Setup" aria-current={setup ? 'page' : undefined}><Icon path={mdiCog} /></a>
      </nav>
      <Banner setup={!!setup} />
      {!home ? <main className="waiting">{linked && <p>Opening your home.</p>}</main> : arriving ? <Arrival data={page} /> : setup ? <Setup result={result} /> : room ? <RoomPage key={room.id} room={room} /> : <Overview rooms={home.rooms} />}
      <Note />
    </div>
  )
}
