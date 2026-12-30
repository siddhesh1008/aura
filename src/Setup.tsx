import { mdiArrowDown, mdiArrowUp, mdiDelete } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { Field, Icon } from './Controls'
import { designerUrl, useDesigner } from './designer'
import { FILE_MAX, freeId, parseFile, type Home, type HomeRoom } from './home'
import { connectable, suggest, type HaEntity } from './match'
import { CATALOG, type Item, type Mood } from './model'
import { isBusy, PHASES, type Printer } from './printer'
import { PrinterDialog } from './PrinterDialog'
import { domainOf, isEntityId } from './protocol'
import { RoomCanvas } from './RoomCanvas'
import { request, saveHome, say, useAura } from './store'
import { WeatherDialog } from './WeatherDialog'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const current = () => useAura.getState().home!
const change = (edit: (h: Home) => Home) => saveHome(edit(current()))
const changeRoom = (id: string, edit: (r: HomeRoom) => HomeRoom) => change((h) => ({ ...h, rooms: h.rooms.map((r) => (r.id === id ? edit(r) : r)) }))

function Connection() {
  const status = useAura((s) => s.status), [url, setUrl] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  if (!status) return <p className="hint">Checking the connection.</p>
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { location.href = (await request<{ to: string }>('POST', 'connect', { url })).to } catch (e) { setError(message(e)); setBusy(false) }
  }
  if (status.configured) return (
    <div className="connection">
      <p><b>{status.online ? 'Connected' : 'Not connected right now'}</b><small>{status.online ? status.url : status.error || `Connecting to ${status.url}.`}</small></p>
      {status.managed ? <small>Set in the container’s settings.</small> : <button onClick={() => void request('POST', 'disconnect', {}).catch((e) => say(message(e), { bad: true }))}>Disconnect</button>}
    </div>
  )
  return (
    <form onSubmit={(e) => void go(e)}>
      <label htmlFor="ha-url">Home Assistant address</label>
      <div className="inline"><input id="ha-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.20:8123" inputMode="url" autoCapitalize="off" autoComplete="off" spellCheck={false} /><button className="primary" disabled={busy || !url.trim()}>{busy ? 'Looking for it' : 'Connect'}</button></div>
      {error ? <small className="bad" role="alert">{error}</small> : <small>You sign in on Home Assistant’s own page. Aura never sees your password.</small>}
    </form>
  )
}

function RoomSetup({ room, index, count, known }: { room: HomeRoom; index: number; count: number; known: HaEntity[] }) {
  const [mark, setMark] = useState(''), items = room.items.filter(connectable), done = items.filter((i) => i.entity).length
  const details = useRef<HTMLDetailsElement>(null)
  useEffect(() => { if (useAura.getState().opened === room.id && details.current) { useAura.setState({ opened: undefined }); details.current.open = true; details.current.scrollIntoView({ block: 'nearest' }) } }, [])
  const names = new Map<string, number>()
  const label = (i: Item) => { const { name } = CATALOG[i.type], n = (names.get(name) ?? 0) + 1; names.set(name, n); return n > 1 ? `${name} ${n}` : name }
  const move = (by: number) => change((h) => { const rooms = [...h.rooms]; rooms.splice(index + by, 0, ...rooms.splice(index, 1)); return { ...h, rooms } })
  const remove = () => { change((h) => ({ ...h, rooms: h.rooms.filter((r) => r.id !== room.id) })); say(`Removed ${room.room.name}.`, { undo: () => change((h) => ({ ...h, rooms: h.rooms.toSpliced(index, 0, room) })) }) }
  const auto = () => {
    const picks = suggest(room.items, known, room.room.name)
    if (!picks.size) return say('No clear matches found. Choose the devices yourself below.')
    changeRoom(room.id, (r) => ({ ...r, items: r.items.map((i) => (picks.has(i.id) ? { ...i, entity: picks.get(i.id)! } : i)) }))
    say(`Matched ${picks.size} ${picks.size === 1 ? 'device' : 'devices'}. Check them below.`)
  }
  return (
    <details className="room-setup" ref={details}>
      <summary><b>{room.room.name}</b><small>{done} of {items.length} connected</small></summary>
      <div className="room-setup-body">
        <div className="preview"><RoomCanvas room={room} mood="day" mark={mark} /></div>
        <div className="fields">
          <div className="field"><label htmlFor={`${room.id}-name`}>Name</label><Field id={`${room.id}-name`} value={room.room.name} maxLength={60} check={(v) => !!v} onCommit={(name) => changeRoom(room.id, (r) => ({ ...r, room: { ...r.room, name } }))} /></div>
          {items.map((i) => {
            const id = `${room.id}-${i.id}`, domains = CATALOG[i.type].domains
            return (
              <div className="field" key={i.id}>
                <label htmlFor={id}>{label(i)}</label>
                <Field id={id} list={`aura-${i.type}`} placeholder={`${domains[0]}.example`} value={i.entity} check={(v) => !v || isEntityId(v)} onFocus={() => setMark(i.id)} onCommit={(entity) => changeRoom(room.id, (r) => ({ ...r, items: r.items.map((x) => (x.id === i.id ? { ...x, entity } : x)) }))} />
                <datalist id={`aura-${i.type}`}>{known.filter((e) => domains.includes(domainOf(e.id))).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</datalist>
              </div>
            )
          })}
          <div className="actions">
            <button disabled={!known.length} onClick={auto}>Match by name</button>
            <button className="icon" disabled={!index} aria-label={`Move ${room.room.name} up`} onClick={() => move(-1)}><Icon path={mdiArrowUp} /></button>
            <button className="icon" disabled={index === count - 1} aria-label={`Move ${room.room.name} down`} onClick={() => move(1)}><Icon path={mdiArrowDown} /></button>
            <button className="icon" aria-label={`Remove ${room.room.name}`} onClick={remove}><Icon path={mdiDelete} /></button>
          </div>
        </div>
      </div>
    </details>
  )
}

function WeatherPlace() {
  const weather = useAura((s) => s.weather), [open, setOpen] = useState(false)
  return (
    <div className="connection">
      <p><b>{weather?.place?.name ?? 'No town chosen'}</b><small className={weather?.error ? 'bad' : undefined}>{weather?.error || 'Shown on the Today page and in your rooms’ windows. Works without Home Assistant.'}</small></p>
      <button onClick={() => setOpen(true)}>{weather?.place ? 'Change' : 'Choose your town'}</button>
      {open && <WeatherDialog onClose={() => setOpen(false)} />}
    </div>
  )
}

function PrinterCard({ printer: p }: { printer: Printer }) {
  const [sure, setSure] = useState(false), send = (path: string, data: object) => void request('POST', path, data).catch((e) => say(message(e), { bad: true }))
  const doing = p.online ? p.report && `${PHASES[p.report.phase]}${isBusy(p.report) ? `, ${p.report.percent}%` : ''}` : p.error || 'Connecting to the printer.'
  return (
    <div className="connection printer-card">
      <p><Field id={`printer-${p.id}`} aria-label={`Name of ${p.name}`} value={p.name} maxLength={40} check={(v) => !!v} onCommit={(name) => send('printers/change', { id: p.id, name })} /><small className={!p.online && p.error ? 'bad' : undefined}>{[p.model !== p.name && p.model, p.host, doing].filter(Boolean).join(' · ')}</small></p>
      {sure ? <><button className="danger" onClick={() => send('printers/remove', { id: p.id })}>Remove it</button><button onClick={() => setSure(false)}>Keep it</button></> : <button onClick={() => setSure(true)}>Remove</button>}
    </div>
  )
}

function Printers() {
  const printers = useAura((s) => s.printers), [open, setOpen] = useState(false)
  return (
    <>
      {printers?.map((p) => <PrinterCard key={p.id} printer={p} />)}
      <div className="bring">
        <button onClick={() => setOpen(true)}>Add a printer</button>
        <small>Follow your prints in Aura. Works with Bambu Lab printers on your network, and only reads from them.</small>
      </div>
      {open && <PrinterDialog onClose={() => setOpen(false)} />}
    </>
  )
}

const DAYLIGHT: [Home['daylight'], string][] = [['auto', 'Follow the sun'], ['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night']]

function Designer({ first }: { first: boolean }) {
  const { url, found, save, link } = useDesigner()
  if (found !== false) return <><a className={`button${first ? ' primary' : ''}`} href={link} target="_blank" rel="noreferrer">Design a room</a><small>Opens Room Designer. When your room is ready, choose Add to Aura there.</small></>
  return (
    <div className="designer">
      <p><b>Room Designer isn’t running at {url}</b><small>Start it, then come back to this page. If it runs somewhere else, enter its address. Don’t have it yet? <a href="https://github.com/siddhesh1008/room-designer" target="_blank" rel="noreferrer">Get Room Designer</a></small></p>
      <div className="field"><label htmlFor="designer-url">Address</label><Field id="designer-url" value={url} check={(v) => !!designerUrl(v)} onCommit={save} inputMode="url" autoCapitalize="off" /></div>
    </div>
  )
}

export function Setup({ result }: { result: string }) {
  const { home, status } = useAura(), file = useRef<HTMLInputElement>(null), online = !!status?.online
  const [known, setKnown] = useState<HaEntity[]>([])
  useEffect(() => { if (online) request<HaEntity[]>('GET', 'entities').then(setKnown, () => {}) }, [online])
  useEffect(() => {
    if (!result) return
    if (result === 'connected') say('Home Assistant is connected.'); else say('The sign-in didn’t finish. Please try again.', { bad: true })
    history.replaceState(null, '', '#/home/setup')
  }, [result])
  if (!home) return null

  const bring = async (files: File[]) => {
    const problems: string[] = [], fresh: HomeRoom[] = []
    let skipped = 0
    for (const f of files) try {
      if (f.size > FILE_MAX) throw new Error('This file is too big to be a preset.')
      const read = parseFile(await f.text())
      skipped += read.skipped
      for (const d of read.designs) fresh.push({ ...d, id: freeId(d.room.name, [...current().rooms, ...fresh].map((r) => r.id)) })
    } catch (e) { problems.push(`${f.name}: ${message(e)}`) }
    if (fresh.length) change((h) => ({ ...h, rooms: [...h.rooms, ...fresh] }))
    say([fresh.length ? `Added ${fresh.map((r) => r.room.name).join(', ')}.` : '', skipped ? `Left out ${skipped} ${skipped === 1 ? 'item' : 'items'} Aura doesn’t know.` : '', ...problems].filter(Boolean).join(' '), { bad: !!problems.length })
  }

  return (
    <main className="setup">
      <h1>Setup</h1>
      <section>
        <h2>Home Assistant</h2>
        <Connection />
      </section>
      <section>
        <h2>Weather</h2>
        <WeatherPlace />
      </section>
      <section>
        <h2>Printers</h2>
        <Printers />
      </section>
      <section>
        <h2>Rooms</h2>
        {home.rooms.map((r, n) => <RoomSetup key={r.id} room={r} index={n} count={home.rooms.length} known={known} />)}
        <div className="bring">
          <Designer first={!home.rooms.length} />
        </div>
        <div className="bring" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void bring([...e.dataTransfer.files]) }}>
          <button onClick={() => file.current?.click()}>Add rooms from a file</button>
          <input ref={file} type="file" hidden multiple accept=".json,application/json" aria-label="Room files" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void bring(files) }} />
          <small>To get a file, open Presets in Room Designer and choose Download.</small>
        </div>
      </section>
      <section>
        <h2>Daylight</h2>
        <div className="segments" role="group" aria-label="Daylight">{DAYLIGHT.map(([v, text]) => <button key={v} aria-pressed={home.daylight === v} onClick={() => change((h) => ({ ...h, daylight: v as 'auto' | Mood }))}>{text}</button>)}</div>
      </section>
    </main>
  )
}
