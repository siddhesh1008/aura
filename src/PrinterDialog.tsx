import { useEffect, useRef, useState } from 'react'
import { request, say } from './store'

const FIELDS = [
  { id: 'host', label: 'IP address', placeholder: '192.168.1.40', inputMode: 'url' },
  { id: 'serial', label: 'Serial number', placeholder: '15 letters and digits', autoCapitalize: 'characters' },
  { id: 'code', label: 'Access code', placeholder: '8 characters', type: 'password' },
] as const

/** Connects a Bambu Lab printer. The access code goes to Aura's server and never comes back. */
export function PrinterDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), first = useRef<HTMLInputElement>(null)
  const [values, setValues] = useState({ host: '', serial: '', code: '', name: '' }), [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { dialog.current!.showModal(); first.current!.focus() }, [])
  const put = (id: string) => (e: React.ChangeEvent<HTMLInputElement>) => { setValues({ ...values, [id]: e.target.value }); setError('') }
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await request('POST', 'printers', { kind: 'bambu', ...values }); say('The printer is connected.'); dialog.current?.close() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }} aria-labelledby="add-printer">
      <div className="sheet">
        <header><h2 id="add-printer">Add a Bambu Lab printer</h2><button onClick={() => dialog.current!.close()}>Close</button></header>
        <p className="hint">You find all three in the settings on the printer’s own screen. The access code is on the LAN Only page. Leave LAN Only switched off, so Bambu Handy keeps working everywhere.</p>
        <form onSubmit={(e) => void add(e)} autoComplete="off">
          {FIELDS.map(({ id, label, ...rest }) => <div className="stack" key={id}><label htmlFor={`printer-${id}`}>{label}</label><input {...rest} id={`printer-${id}`} ref={id === 'host' ? first : undefined} value={values[id]} onChange={put(id)} maxLength={253} autoComplete={id === 'code' ? 'new-password' : 'off'} spellCheck={false} /></div>)}
          <div className="stack"><label htmlFor="printer-name">Name, if you like</label><input id="printer-name" value={values.name} onChange={put('name')} placeholder="Workshop printer" maxLength={40} autoComplete="off" /></div>
          <p role="status" className="bad">{error}</p>
          <button className="primary" disabled={busy || !values.host.trim() || !values.serial.trim() || !values.code.trim()}>{busy ? 'Connecting to the printer' : 'Connect'}</button>
          <small>Aura only reads what the printer reports. The access code stays on Aura’s server and is never shown again.</small>
        </form>
      </div>
    </dialog>
  )
}
