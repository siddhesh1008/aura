import { useEffect, useRef, useState } from 'react'
import { readPlace, type Place } from './outside'
import { request, useAura } from './store'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Chooses the town whose weather Aura shows. */
export function WeatherDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), weather = useAura((s) => s.weather), place = weather?.place
  const [text, setText] = useState(''), [found, setFound] = useState<Place[]>(), [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { dialog.current!.showModal(); if (!place) input.current!.focus() }, [])
  const run = async (job: () => Promise<unknown>) => { setBusy(true); setError(''); try { await job() } catch (e) { setError(message(e)) } setBusy(false) }
  const search = (e: React.FormEvent) => { e.preventDefault(); void run(async () => setFound((await request<unknown[]>('GET', `places?${new URLSearchParams({ q: text, lang: navigator.language })}`)).flatMap((p) => readPlace(p) ?? []))) }
  const save = (next: Place | null) => request('PUT', 'weather', { place: next })
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }} aria-labelledby="weather-place">
      <div className="sheet">
        <header><h2 id="weather-place">Weather</h2><button onClick={() => dialog.current!.close()}>Close</button></header>
        {place && <ul>
          <li>
            <p><b>{place.name}</b><small className={weather!.error ? 'bad' : undefined}>{weather!.error || 'Shown on the Today page and in your rooms’ windows'}</small></p>
            <button disabled={busy} onClick={() => void run(() => save(null))}>Remove</button>
          </li>
        </ul>}
        <form onSubmit={search}>
          <label htmlFor="town">{place ? 'Choose another town' : 'Your town'}</label>
          <input id="town" ref={input} value={text} onChange={(e) => { setText(e.target.value); setFound(undefined); setError('') }} placeholder="Lisbon, Portugal" maxLength={80} autoComplete="off" spellCheck={false} />
          {!!found?.length && <ul className="places">{found.map((p) => <li key={p.name}><button type="button" disabled={busy} onClick={() => void run(async () => { await save(p); dialog.current?.close() })}>{p.name}</button></li>)}</ul>}
          <p role="status" className={error ? 'bad' : 'hint'}>{error || (found && !found.length ? 'No town found. Check the spelling, or try a bigger town nearby.' : '')}</p>
          <button className="primary" disabled={busy || text.trim().length < 2}>{busy ? 'One moment' : 'Search'}</button>
          <small>Weather by <a href="https://open-meteo.com" target="_blank" rel="noreferrer">Open-Meteo</a>, places by <a href="https://www.geonames.org" target="_blank" rel="noreferrer">GeoNames</a>. Aura sends them only what you search for and the town’s position.</small>
        </form>
      </div>
    </dialog>
  )
}
