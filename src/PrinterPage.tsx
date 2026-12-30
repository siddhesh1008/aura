import { clockText, whenText, wallTime } from './day'
import { useNow } from './HomePage'
import { isBusy, leftText, PHASES, type Feeder, type Heat, type Printer, type Report } from './printer'
import { useAura } from './store'

export const Progress = ({ report: r, name }: { report: Report; name: string }) => <div className="progress" data-phase={r.phase} role="progressbar" aria-label={`Progress of ${name}`} aria-valuenow={r.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${r.percent}%` }} /></div>

const Heats = ({ heats }: { heats: Heat[] }) => (
  <section className="panel" aria-label="Temperatures">
    <header><h2>Temperatures</h2></header>
    <ul className="facts">{heats.map((h) => <li key={h.name} data-hot={h.goal > 0}><span>{h.name}</span><b className="num">{h.now}°</b><small className="num">{h.goal ? `of ${h.goal}°` : ''}</small></li>)}</ul>
  </section>
)

const Filament = ({ feeders }: { feeders: Feeder[] }) => (
  <section className="panel" aria-label="Filament">
    <header><h2>Filament</h2></header>
    {feeders.map((f, n) => (
      <div className="feeder" key={n}>
        <p><b>{f.name}</b>{f.humidity !== null && <small>{f.humidity}% humidity</small>}</p>
        {f.spools.length ? <ul>{f.spools.map((s, i) => (
          <li key={i} data-used={s.inUse}>
            <i style={s.colour ? { background: s.colour } : undefined} data-clear={!s.colour} />
            <span>{s.kind}</span>
            <small>{[s.slot, s.left !== null && `${s.left}% left`, s.inUse && 'in use'].filter(Boolean).join(', ')}</small>
          </li>
        ))}</ul> : <small>Empty</small>}
      </div>
    ))}
  </section>
)

function OnePrinter({ printer: p, now }: { printer: Printer; now: Date }) {
  const r = p.report, busy = isBusy(r), seen = p.lastSeen && whenText(wallTime(new Date(p.lastSeen)), now)
  const away = !p.online && <p className="away" role="status">{p.error || 'Connecting to the printer.'}{r && seen && ` This is how things were at ${seen}.`}</p>
  return (
    <article className="printer" aria-label={p.name} data-away={!p.online}>
      <section className="panel print" aria-label="Print">
        <header><h1>{p.name}</h1>{p.model && p.model !== p.name && <span>{p.model}</span>}</header>
        {away}
        {r && <>
          <p className="phase" data-phase={r.phase}><b>{PHASES[r.phase]}</b>{r.stage && <span>{r.stage}</span>}</p>
          {(busy || r.phase === 'finished' || r.phase === 'failed') ? <>
            <p className="percent num">{r.percent}<small>%</small></p>
            <Progress report={r} name={p.name} />
            {r.job && <p className="job-name">{r.job}</p>}
            <dl>
              {r.ends !== null && p.online && <><div><dt>Time left</dt><dd className="num">{leftText(r.ends, now)}</dd></div><div><dt>Done around</dt><dd className="num">{whenText(wallTime(new Date(r.ends)), now)}</dd></div></>}
              {r.layers > 0 && <div><dt>Layer</dt><dd className="num">{r.layer} of {r.layers}</dd></div>}
              {!busy && r.since !== null && <div><dt>Since</dt><dd className="num">{whenText(wallTime(new Date(r.since)), now)}</dd></div>}
            </dl>
          </> : <p className="hint">{r.phase === 'cancelled' && r.job ? `“${r.job}” was cancelled.` : 'Start a print from Bambu Studio or Bambu Handy, and you can follow it here.'}</p>}
          {!!r.notices.length && <p className="notices"><b>The printer has a message for you</b><span>Look at its screen, or look up the code: {r.notices.map((n, i) => <span key={n.code}>{i > 0 && ', '}<a className="num" href={n.link} target="_blank" rel="noreferrer">{n.code}</a></span>)}</span></p>}
        </>}
      </section>
      {r && !!r.heats.length && <Heats heats={r.heats} />}
      {r && !!r.feeders.length && <Filament feeders={r.feeders} />}
    </article>
  )
}

export function PrinterPage() {
  const printers = useAura((s) => s.printers), now = useNow()
  return (
    <main className="printers">
      {printers?.length ? printers.map((p) => <OnePrinter key={p.id} printer={p} now={now} />) : printers && <p className="hint">No printer is connected yet. <a href="#/home/setup">Add one in Setup</a></p>}
    </main>
  )
}

/** The print that matters most, as one line under the clock. */
export function PrintLine({ printer: { name, report, online } }: { printer: Printer }) {
  const r = report!, paused = r.phase === 'paused'
  const after = !online ? 'not connected' : r.phase === 'finished' ? '' : r.ends !== null && r.phase === 'printing' ? `${r.percent}%, until ${clockText(new Date(r.ends))}` : `${r.percent}%`
  return (
    <a className="print-line" href="#/printers" data-phase={r.phase} title={r.job || name}>
      <p className="next"><b className={paused || r.phase === 'failed' ? 'late' : undefined}>{PHASES[r.phase]}</b> <span>{paused && r.stage ? r.stage : r.job || name}</span> {after && <small>{after}</small>}</p>
      <Progress report={r} name={name} />
    </a>
  )
}
