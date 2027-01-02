import { mdiChevronDown, mdiCog, mdiHome, mdiMinus, mdiPlus } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Arrival } from './Arrival'
import { isDue, NO_DAY } from './day'
import { Devices, Icon, LightsButton, useOffline } from './Controls'
import { isOn, missing, reading, summary } from './entities'
import type { HomeRoom } from './home'
import { HomePage } from './HomePage'
import { LightsPage } from './LightsPage'
import { CATALOG, type Item } from './model'
import { canSwitch, domainOf } from './protocol'
import { RoomCanvas, useMood } from './RoomCanvas'
import type { RoomView, Spot } from './scene/view'
import { ZOOM_MAX } from './scene/zoom'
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
            <div><p><b>{r.room.name}</b><small>{summary(r.items, entities)}</small></p><LightsButton rooms={[r]} label={r.room.name} /></div>
            <a href={`#/rooms/${r.id}`} aria-label={`Open ${r.room.name}`}><RoomCanvas room={r} mood={mood} /></a>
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

interface Drag { x: number; y: number; az: number; el: number; moved: boolean; pans: boolean; fingers: boolean }

function RoomPage({ room }: { room: HomeRoom }) {
  const view = useRef<RoomView>(null), stage = useRef<HTMLDivElement>(null), mood = useMood(), entities = useAura((s) => s.entities)
  const [spots, setSpots] = useState<Spot[]>([]), [zoom, setZoom] = useState(1), [home, setHome] = useState(true)
  const drag = useRef<Drag | null>(null), touching = useRef(new Map<number, { x: number; y: number }>())
  const moved = (s: Spot[]) => { setSpots(s); setZoom(view.current?.zoom ?? 1); setHome(view.current?.atHome ?? true) }
  const inStage = (e: { clientX: number; clientY: number }) => { const box = stage.current!.getBoundingClientRect(); return { x: e.clientX - box.left, y: e.clientY - box.top } }
  const down = (e: React.PointerEvent) => {
    if (!view.current) return
    if (e.isPrimary) touching.current.clear()
    touching.current.set(e.pointerId, inStage(e))
    const { azimuth: az, elevation: el } = view.current.angle
    if (e.isPrimary) drag.current = { x: e.clientX, y: e.clientY, az, el, moved: false, pans: e.button === 2 || e.shiftKey, fingers: false }
    // From the second finger on it is a pinch, which neither turns the room nor switches anything.
    else if (drag.current) drag.current.moved = drag.current.fingers = true
  }
  useEffect(() => {
    const el = stage.current!, all = touching.current
    const spread = () => { const [a, b] = [...all.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) } }
    const move = (e: PointerEvent) => {
      const d = drag.current, v = view.current
      if (!d || !v || !all.has(e.pointerId)) return
      if (d.fingers) {
        const pair = all.size === 2, was = pair && spread()
        all.set(e.pointerId, inStage(e))
        if (was) { const is = spread(); v.pan(is.x - was.x, is.y - was.y); v.zoomBy(is.far / was.far, is) }
        return
      }
      const dx = e.clientX - d.x, dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) < 8) return
      d.moved = true
      if (d.pans) { v.pan(dx, dy); d.x = e.clientX; d.y = e.clientY } else v.setAngle(d.az - dx * 0.35, d.el + dy * 0.2)
    }
    // The click that ends a drag comes right after, and must not switch the lamp under the finger.
    const up = (e: PointerEvent) => { all.delete(e.pointerId); const d = drag.current; if (d && !all.size) setTimeout(() => { if (drag.current === d) drag.current = null }) }
    const cancel = (e: PointerEvent) => { all.delete(e.pointerId); if (!all.size) drag.current = null }
    const wheel = (e: WheelEvent) => {
      const by = e.deltaY * (e.deltaMode ? 16 : 1)
      // A pinch on a trackpad arrives as small steps with Ctrl. Fully zoomed out, the page may scroll.
      if (view.current?.zoomBy(Math.exp(-Math.max(-60, Math.min(60, by)) * (e.ctrlKey ? 0.012 : 0.003)), inStage(e)) || e.ctrlKey) e.preventDefault()
    }
    // Safari has its own events for a pinch on a trackpad.
    let scale = 1
    const pinch = (e: Event) => { e.preventDefault(); const g = e as Event & { scale: number; clientX: number; clientY: number }; if (e.type === 'gesturechange' && !all.size) view.current?.zoomBy(g.scale / scale, inStage(g)); scale = e.type === 'gesturechange' ? g.scale : 1 }
    // Another tab or app, or the screen going off: coming back shows the room as it always starts.
    const left = () => { if (document.hidden) { all.clear(); drag.current = null; view.current?.reset() } }
    document.addEventListener('visibilitychange', left)
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel)
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('gesturestart', pinch); el.addEventListener('gesturechange', pinch)
    return () => { document.removeEventListener('visibilitychange', left); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); el.removeEventListener('wheel', wheel); el.removeEventListener('gesturestart', pinch); el.removeEventListener('gesturechange', pinch) }
  }, [])
  const keys = (e: React.KeyboardEvent) => {
    const v = view.current, by = { ArrowLeft: [15, 0], ArrowRight: [-15, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key]
    if (!v || e.metaKey || e.ctrlKey || e.altKey) return
    if (by && e.shiftKey) v.pan(by[0] * 4, by[1] * 12)
    else if (by) { const { azimuth, elevation } = v.angle; v.setAngle(azimuth + by[0], elevation + by[1]) }
    else if (e.key === '+' || e.key === '=') v.zoomBy(1.5, undefined, true)
    else if (e.key === '-') v.zoomBy(1 / 1.5, undefined, true)
    else if (e.key === '0' || e.key === 'Home') v.goHome()
    else return
    e.preventDefault()
  }
  return (
    <main className="room">
      <div className="stage" ref={stage} role="group" tabIndex={0} aria-label={`${room.room.name}. Use the arrow keys to turn it, plus and minus to zoom, 0 to go back to the home view, and Shift with the arrow keys to move around.`} onKeyDown={keys} onPointerDown={down} onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={(e) => { if (!(e.target as Element).closest('button')) view.current?.zoomBy(2, inStage(e), true) }}
        onClickCapture={(e) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault() } }}>
        <RoomCanvas room={room} mood={mood} pad={0.25} shadows={6} view={view} onMove={moved} />
        <Marks room={room} spots={spots} />
        <div className="zoom" role="group" aria-label="View" onPointerDown={(e) => e.stopPropagation()}>
          <button className="icon" aria-label="Home view" title="Home view" disabled={home} onClick={() => view.current?.goHome()}><Icon path={mdiHome} /></button>
          <button className="icon" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 1.001} onClick={() => view.current?.zoomBy(1 / 1.5, undefined, true)}><Icon path={mdiMinus} /></button>
          <button className="icon" aria-label="Zoom in" title="Zoom in" disabled={zoom >= ZOOM_MAX - 0.001} onClick={() => view.current?.zoomBy(1.5, undefined, true)}><Icon path={mdiPlus} /></button>
        </div>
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

/** The Rooms tab, with a small list to go straight to one of them. */
function RoomsTab({ rooms, here, room }: { rooms: HomeRoom[]; here: boolean; room?: HomeRoom }) {
  const [open, setOpen] = useState(false), tab = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!tab.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    addEventListener('pointerdown', away, true); addEventListener('focusin', away); addEventListener('keydown', key)
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('focusin', away); removeEventListener('keydown', key) }
  }, [open])
  return (
    <span className={here ? 'rooms-tab here' : 'rooms-tab'} ref={tab}>
      <a href="#/rooms" aria-current={here && !room ? 'page' : undefined}>Rooms</a>
      <button className="icon" ref={button} aria-label="Choose a room" title="Choose a room" aria-expanded={open} aria-controls="rooms-list" onClick={() => setOpen(!open)}><Icon path={mdiChevronDown} /></button>
      <ul id="rooms-list" hidden={!open}>
        {rooms.map((r) => <li key={r.id}><a href={`#/rooms/${r.id}`} aria-current={r === room ? 'page' : undefined} onClick={() => setOpen(false)}>{r.room.name}</a></li>)}
      </ul>
    </span>
  )
}

export function App() {
  const hash = useHash(), [path, result = ''] = hash.replace(/^#\/?/, '').split('?'), [first, page = ''] = path.split('/')
  const arriving = first === 'add'
  const { home, day, linked, panels } = useAura()
  const room = useMemo(() => arriving ? undefined : home?.rooms.find((r) => r.id === page), [home, page, arriving])

  useEffect(openLive, [])
  useAlerts()
  useEffect(() => {
    if (!result) useAura.setState({ note: undefined })
  }, [path])

  const inRooms = first === 'rooms' || !!room, inLights = first === 'lights', setup = !arriving && (page === 'setup' || (inRooms && home && !home.rooms.length))
  return (
    <div className="app">
      <nav aria-label="Pages">
        <a className="brand" href="#/home" aria-label="Aura, home">Aura</a>
        <div>
          <a href="#/home" aria-current={!inRooms && !inLights && !setup && !arriving ? 'page' : undefined}>Today</a>
          {!!home?.rooms.length && <RoomsTab key={path} rooms={home.rooms} here={inRooms && !setup} room={room} />}
          {!!panels?.length && <a href="#/lights" aria-current={inLights ? 'page' : undefined}>Lights</a>}
        </div>
        <a className="icon" href="#/home/setup" aria-label="Setup" aria-current={setup ? 'page' : undefined}><Icon path={mdiCog} /></a>
      </nav>
      <Banner />
      {!home ? <main className="waiting">{linked && <p>Opening your home.</p>}</main> : arriving ? <Arrival data={page} /> : setup ? <Setup result={result} /> : room ? <RoomPage key={room.id} room={room} /> : inLights ? <LightsPage /> : inRooms ? <Overview rooms={home.rooms} /> : <HomePage rooms={home.rooms} plans={day ?? NO_DAY} />}
      <Note />
    </div>
  )
}
