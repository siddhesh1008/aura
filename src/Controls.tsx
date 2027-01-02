import { mdiArrowDown, mdiArrowUp, mdiLightbulbGroup, mdiLightbulbGroupOff, mdiMinus, mdiPalette, mdiPause, mdiPlay, mdiPlus, mdiStop } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { degrees, isOn, lightsIn, missing, reading } from './entities'
import { CATALOG, type Item } from './model'
import { canSwitch, domainOf, guarded, type Entity } from './protocol'
import { act, preview, useAura } from './store'
import type { HomeRoom } from './home'

export const Icon = ({ path }: { path: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>

/** Commits when the field is left or Enter is pressed, so half-typed text is never saved. */
export function Field({ id, value, onCommit, check, ...rest }: { id: string; value: string; onCommit: (v: string) => void; check?: (v: string) => boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'id'>) {
  const [draft, setDraft] = useState<string>(), text = draft ?? value, bad = !!check && !check(text.trim())
  return <input {...rest} id={id} value={text} aria-invalid={bad} autoComplete="off" spellCheck={false} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} onBlur={() => { if (draft !== undefined && !bad && draft.trim() !== value) onCommit(draft.trim()); if (!bad) setDraft(undefined) }} />
}

/** Shows the change while dragging, and sends it once on release. */
export function Range({ label, value, min = 0, onShow, onSend }: { label: string; value: number; min?: number; onShow: (pct: number) => void; onSend: (pct: number) => void }) {
  const input = useRef<HTMLInputElement>(null), [drag, setDrag] = useState<number>(), send = useRef(onSend)
  send.current = onSend
  useEffect(() => {
    const el = input.current!, done = () => { setDrag(undefined); send.current(+el.value) }
    el.addEventListener('change', done)
    return () => el.removeEventListener('change', done)
  }, [])
  const shown = drag ?? value
  return <input ref={input} type="range" min={min} max={100} aria-label={label} aria-valuetext={`${shown}%`} value={shown} style={{ '--at': `${shown}%` } as React.CSSProperties} onInput={(e) => { const pct = +e.currentTarget.value; setDrag(pct); onShow(pct) }} onChange={() => {}} />
}
const Slider = ({ label, value, kind, id }: { label: string; value: number; kind: 'brightness' | 'volume' | 'position'; id: string }) => <Range key={id} label={label} value={value} min={kind === 'brightness' ? 1 : 0} onShow={(pct) => preview(id, { do: kind, pct })} onSend={(pct) => void act(id, { do: kind, pct })} />

export const Switch = ({ label, on, disabled, onFlip }: { label: string; on: boolean; disabled?: boolean; onFlip: (on: boolean) => void }) => <input className="switch" type="checkbox" role="switch" aria-label={label} checked={on} disabled={disabled} onChange={(e) => onFlip(e.target.checked)} />

const WHITES: [string, number, string][] = [['Candle', 2000, '#ff9a45'], ['Warm white', 2700, '#ffc58a'], ['Neutral white', 4000, '#ffe3c0'], ['Cool white', 6000, '#dfeaff']]
const COLOURS: [string, [number, number, number]][] = [['Red', [255, 70, 60]], ['Pink', [255, 110, 175]], ['Violet', [165, 110, 255]], ['Blue', [80, 130, 255]], ['Green', [90, 220, 120]]]

function Light({ e, name, off }: { e: Entity; name: string; off: boolean }) {
  const [open, setOpen] = useState(false), on = isOn(e)
  const modes = Array.isArray(e.attrs.supported_color_modes) ? e.attrs.supported_color_modes as string[] : []
  const dims = modes.some((m) => !['onoff', 'unknown'].includes(m)), white = modes.includes('color_temp'), colour = modes.some((m) => ['hs', 'rgb', 'xy', 'rgbw', 'rgbww'].includes(m))
  const lo = Number(e.attrs.min_color_temp_kelvin) || 2000, hi = Number(e.attrs.max_color_temp_kelvin) || 6500
  return (
    <>
      <div className="row">
        <span><b>{name}</b><small>{reading(e)}</small></span>
        {on && (white || colour) && <button className="icon" aria-label={`Colour of ${name}`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon path={mdiPalette} /></button>}
        <Switch label={name} on={on} disabled={off} onFlip={(v) => void act(e.id, { do: 'power', on: v })} />
      </div>
      {on && dims && !off && <Slider id={e.id} kind="brightness" label={`Brightness of ${name}`} value={Math.max(1, Math.round((Number(e.attrs.brightness) || 255) / 2.55))} />}
      {on && open && !off && (
        <div className="swatches">
          {white && WHITES.map(([label, k, c]) => <button key={label} aria-label={label} title={label} style={{ background: c }} onClick={() => void act(e.id, { do: 'kelvin', k: Math.min(hi, Math.max(lo, k)) })} />)}
          {colour && COLOURS.map(([label, rgb]) => <button key={label} aria-label={label} title={label} style={{ background: `rgb(${rgb})` }} onClick={() => void act(e.id, { do: 'rgb', rgb })} />)}
        </div>
      )}
    </>
  )
}

function Climate({ e, name, off }: { e: Entity; name: string; off: boolean }) {
  const goal = e.attrs.temperature, step = Number(e.attrs.target_temp_step) || 0.5, modes = Array.isArray(e.attrs.hvac_modes) ? e.attrs.hvac_modes as string[] : []
  const heat = modes.find((m) => ['heat', 'auto', 'heat_cool'].includes(m))
  const to = (d: number) => void act(e.id, { do: 'temperature', value: Math.min(Number(e.attrs.max_temp) || 35, Math.max(Number(e.attrs.min_temp) || 5, Math.round((Number(goal) + d * step) / step) * step)) })
  return (
    <>
      <div className="row">
        <span><b>{name}</b><small>{[degrees(e.attrs.current_temperature) && `${degrees(e.attrs.current_temperature)} now`, e.state === 'off' ? 'Off' : isOn(e) ? 'Heating' : ''].filter(Boolean).join(', ')}</small></span>
        {heat && modes.includes('off') && <Switch label={name} on={e.state !== 'off'} disabled={off} onFlip={(v) => void act(e.id, { do: 'mode', mode: v ? heat : 'off' })} />}
      </div>
      {typeof goal === 'number' && e.state !== 'off' && (
        <div className="stepper">
          <button className="icon" disabled={off} aria-label="Cooler" onClick={() => to(-1)}><Icon path={mdiMinus} /></button>
          <output aria-label="Target temperature">{goal.toFixed(1)}°</output>
          <button className="icon" disabled={off} aria-label="Warmer" onClick={() => to(1)}><Icon path={mdiPlus} /></button>
        </div>
      )}
    </>
  )
}

function Media({ e, name, off }: { e: Entity; name: string; off: boolean }) {
  const on = isOn(e), playing = e.state === 'playing'
  return (
    <>
      <div className="row">
        <span><b>{name}</b><small>{on && e.attrs.media_title ? String(e.attrs.media_title) : reading(e)}</small></span>
        {on && <button className="icon" disabled={off} aria-label={playing ? 'Pause' : 'Play'} onClick={() => void act(e.id, { do: 'playPause' })}><Icon path={playing ? mdiPause : mdiPlay} /></button>}
        <Switch label={name} on={on} disabled={off} onFlip={(v) => void act(e.id, { do: 'power', on: v })} />
      </div>
      {on && !off && typeof e.attrs.volume_level === 'number' && <Slider id={e.id} kind="volume" label={`Volume of ${name}`} value={Math.round(e.attrs.volume_level * 100)} />}
    </>
  )
}

function Cover({ e, name, off }: { e: Entity; name: string; off: boolean }) {
  const at = e.attrs.current_position
  return (
    <>
      <div className="row">
        <span><b>{name}</b><small>{typeof at === 'number' && at > 0 && at < 100 ? `${at}% open` : reading(e)}</small></span>
        {!guarded(e) && ([['open', 'Open', mdiArrowUp], ['stop', 'Stop', mdiStop], ['close', 'Close', mdiArrowDown]] as const).map(([what, label, icon]) => <button key={what} className="icon" disabled={off} aria-label={`${label} ${name}`} onClick={() => void act(e.id, { do: what })}><Icon path={icon} /></button>)}
      </div>
      {!guarded(e) && !off && typeof at === 'number' && <Slider id={e.id} kind="position" label={`Position of ${name}`} value={at} />}
    </>
  )
}

/** "Living room table lamp" is just "Table lamp" inside the living room. */
export function shortName(name: string, room: string) {
  const rest = name.toLowerCase().startsWith(`${room.toLowerCase()} `) ? name.slice(room.length + 1) : name
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}
export const useOffline = () => useAura((s) => !s.linked || !s.status?.online)

function Device({ item, room }: { item: Item; room: string }) {
  const e = useAura((s) => s.entities[item.entity]), offline = useOffline()
  if (!e || missing(e)) return <div className="row"><span><b>{shortName(e?.name ?? CATALOG[item.type].name, room)}</b><small>{offline && !e ? 'Waiting for Home Assistant' : reading(e)}</small></span></div>
  const name = shortName(e.name, room), props = { e, name, off: offline }
  switch (domainOf(e.id)) {
    case 'light': return <Light {...props} />
    case 'climate': return <Climate {...props} />
    case 'media_player': return <Media {...props} />
    case 'cover': return <Cover {...props} />
    default: return <div className="row"><span><b>{name}</b><small>{reading(e)}</small></span>{canSwitch(e.id) && <Switch label={name} on={isOn(e)} disabled={offline} onFlip={(v) => void act(e.id, { do: 'power', on: v })} />}</div>
  }
}

const ORDER = ['light', 'switch', 'input_boolean', 'media_player', 'climate', 'cover']
export function Devices({ room }: { room: HomeRoom }) {
  const rank = (i: Item) => { const n = ORDER.indexOf(domainOf(i.entity)); return n < 0 ? ORDER.length : n }
  const items = [...new Map(room.items.filter((i) => i.entity).map((i) => [i.entity, i])).values()].sort((a, b) => rank(a) - rank(b))
  if (!items.length) return <p className="hint">Nothing in this room is connected yet. <a href="#/home/setup">Match its devices in Setup</a></p>
  return <ul className="devices">{items.map((i) => <li key={i.entity}><Device item={i} room={room.room.name} /></li>)}</ul>
}

export const allLights = (rooms: HomeRoom[]) => [...new Set(rooms.flatMap((r) => lightsIn(r.items)))]

export function LightsButton({ rooms, label }: { rooms: HomeRoom[]; label: string }) {
  const entities = useAura((s) => s.entities), offline = useOffline()
  const lights = allLights(rooms).filter((id) => canSwitch(id) && !missing(entities[id])), on = lights.filter((id) => isOn(entities[id]))
  if (!lights.length) return null
  return <button className={`icon lights${on.length ? ' lit' : ''}`} disabled={offline} aria-label={on.length ? `Turn off the lights, ${label}` : `Turn on the lights, ${label}`} onClick={() => { for (const id of on.length ? on : lights) void act(id, { do: 'power', on: !on.length }) }}><Icon path={on.length ? mdiLightbulbGroup : mdiLightbulbGroupOff} /></button>
}
