import { useEffect, useRef, useState } from 'react'
import { request, say } from './store'

/** Pairs Nanoleaf panels. Their key stays on Aura's server. */
export function PanelDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), first = useRef<HTMLInputElement>(null)
  const [host, setHost] = useState(''), [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { dialog.current!.showModal(); first.current!.focus() }, [])
  const pair = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await request('POST', 'panels', { host, name }); say('Your panels are connected. Find them under Lights.'); dialog.current?.close() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }} aria-labelledby="add-panels">
      <div className="sheet">
        <header><h2 id="add-panels">Add Nanoleaf panels</h2><button onClick={() => dialog.current!.close()}>Close</button></header>
        <p className="hint">Works with Shapes, Lines, Canvas, Elements and Light Panels. Aura gets its own key, so your other apps keep theirs.</p>
        <form onSubmit={(e) => void pair(e)}>
          <label htmlFor="panels-host">IP address of the panels</label>
          <input id="panels-host" ref={first} value={host} onChange={(e) => { setHost(e.target.value); setError('') }} placeholder="192.168.1.30" inputMode="url" maxLength={253} autoCapitalize="off" autoComplete="off" spellCheck={false} />
          <small>Your router lists it with its connected devices.</small>
          <label htmlFor="panels-name">Name, if you like</label>
          <input id="panels-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Desk panels" maxLength={40} autoComplete="off" />
          <p>Now hold the power button on the panels for 5 to 7 seconds, until the lights blink. Then press Pair within 30 seconds.</p>
          <p role="status" className="bad">{error}</p>
          <button className="primary" disabled={busy || !host.trim()}>{busy ? 'Pairing' : 'Pair'}</button>
        </form>
      </div>
    </dialog>
  )
}
