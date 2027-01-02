import { mdiRotateLeft, mdiRotateRight } from '@mdi/js'
import { useMemo } from 'react'
import { Icon, Range, Switch } from './Controls'
import { patternOf, SPIN_STEP, type Look, type PanelSet, type Scene } from './panels'
import { changePanels, panelAct, previewPanels, useAura } from './store'

const PLAIN = '#8d99a5'
const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined

/** The colour of a piece. In a moving scene it drifts through the palette, and `at` says where it starts. */
const colourOf = (look: Look, id: number, at: number) => look.kind === 'solid' ? look.colour : look.kind === 'fixed' ? look.colours[id] ?? PLAIN : look.kind === 'moving' ? look.colours[Math.floor(at * look.colours.length) % look.colours.length] : PLAIN

/** The panels exactly as they hang on the wall. */
export function Pattern({ set: s }: { set: PanelSet }) {
  const { panels, turned, spin, look } = s, lit = s.on && s.online
  const { pieces, x, y, w, h } = useMemo(() => patternOf(panels, turned + spin), [panels, turned, spin])
  const moving = lit && look.kind === 'moving' && look.colours.length > 1 && !still?.matches, pad = 50
  const draw = (glow: boolean) => pieces.map((p) => {
    const at = Math.min(0.999, Math.max(0, (p.points[0][0] - x) / w)), colour = lit && p.form !== 'joint' ? colourOf(look, p.id, at) : '#232b34', bar = p.form === 'bar'
    if (glow && p.form === 'joint') return null
    const shift = !glow && moving && p.form !== 'joint' ? (() => { const n = look.colours.length, from = Math.floor(at * n), c = look.colours.map((_, i) => look.colours[(from + i) % n]); return <animate attributeName={bar ? 'stroke' : 'fill'} values={[...c, c[0]].join(';')} dur={`${n * 4}s`} repeatCount="indefinite" /> })() : null
    const d = `M${p.points.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}`
    if (bar) return <path key={p.key} className="bar" d={d} stroke={colour}>{shift}</path>
    if (p.points.length < 3) return <circle key={p.key} cx={p.points[0][0]} cy={p.points[0][1]} r={p.form === 'joint' ? 11 : 22} fill={colour}>{shift}</circle>
    return <path key={p.key} className={p.form} d={`${d}Z`} fill={colour}>{shift}</path>
  })
  const dim = 0.4 + 0.6 * (s.brightness / 100)
  return (
    <svg className="pattern" viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`} role="img" aria-label={`${s.name}, ${pieces.filter((p) => p.form !== 'joint').length} lights`}>
      {lit && <g className="glow" opacity={dim * 0.55}>{draw(true)}</g>}
      <g opacity={lit ? dim : 1}>{draw(false)}</g>
    </svg>
  )
}

const swatch = ({ colours: c, moves }: Scene) => !c.length ? undefined : { background: c.length === 1 ? c[0] : moves ? `linear-gradient(90deg, ${c.join(', ')})` : `linear-gradient(90deg, ${c.map((x, i) => `${x} ${(i * 100) / c.length}% ${((i + 1) * 100) / c.length}%`).join(', ')})` }

function OneSet({ set: s }: { set: PanelSet }) {
  const off = !s.online, spin = (by: number) => changePanels(s.id, { spin: s.spin + by })
  return (
    <article className="panel-set" aria-label={s.name}>
      <section className="panel wall" aria-label="Pattern">
        <header><h1>{s.name}</h1>
          <button className="icon" aria-label="Turn the pattern left" title="Turn the pattern left" onClick={() => spin(-SPIN_STEP)}><Icon path={mdiRotateLeft} /></button>
          <button className="icon" aria-label="Turn the pattern right" title="Turn the pattern right" onClick={() => spin(SPIN_STEP)}><Icon path={mdiRotateRight} /></button>
        </header>
        <Pattern set={s} />
      </section>
      <section className="panel" aria-label="Controls">
        <div className="row"><span><b>{off ? 'Not connected' : s.on ? 'On' : 'Off'}</b><small>{off ? '' : s.on ? [s.scene, `${s.brightness}%`].filter(Boolean).join(', ') : ''}</small></span><Switch label={s.name} on={s.on && !off} disabled={off} onFlip={(on) => void panelAct(s.id, { do: 'power', on })} /></div>
        {off && <p className="away" role="status">{s.error || 'Connecting to the panels.'}</p>}
        {!off && s.on && <Range label={`Brightness of ${s.name}`} min={1} value={Math.max(1, s.brightness)} onShow={(pct) => previewPanels(s.id, { do: 'brightness', pct })} onSend={(pct) => void panelAct(s.id, { do: 'brightness', pct })} />}
        {!off && s.on && s.look.kind === 'unknown' && <p className="hint">The panels don’t say which colours they’re showing right now.</p>}
        {!!s.scenes.length && <>
          <h2>Scenes</h2>
          <ul className="scenes">{s.scenes.map((x) => <li key={x.name}><button disabled={off} aria-pressed={s.on && s.scene === x.name} onClick={() => void panelAct(s.id, { do: 'scene', name: x.name })}><i style={swatch(x)} /><span>{x.name}</span></button></li>)}</ul>
        </>}
      </section>
    </article>
  )
}

export function LightsPage() {
  const sets = useAura((s) => s.panels)
  return <main className="lights-page">{sets?.length ? sets.map((s) => <OneSet key={s.id} set={s} />) : sets && <p className="hint">No panels are connected yet. <a href="#/home/setup">Add them in Setup</a></p>}</main>
}
