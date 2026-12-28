import { useEffect, useRef, useState } from 'react'
import { COLOURS, NAME_MAX, type Calendar, type Colour } from './calendar'
import { Field } from './Controls'
import { request, useAura } from './store'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>

const KINDS: { id: string; name: string; steps: React.ReactNode[]; note?: string; example: string }[] = [
  {
    id: 'google', name: 'Google', example: 'https://calendar.google.com/calendar/ical/…/basic.ics',
    steps: [<>On a computer, open <Out to="https://calendar.google.com/calendar/r/settings">Google Calendar settings</Out>.</>, <>On the left, choose your calendar under <b>Settings for my calendars</b>.</>, <>Under <b>Integrate calendar</b>, copy the <b>Secret address in iCal format</b>.</>],
    note: 'On a work account, your company may have hidden this address.',
  },
  {
    id: 'apple', name: 'Apple', example: 'webcal://p01-caldav.icloud.com/published/2/…',
    steps: [<>On your iPhone, open <b>Calendar</b> and tap <b>Calendars</b>.</>, <>Tap the info button next to your iCloud calendar and turn on <b>Public Calendar</b>.</>, <>Tap <b>Share Link</b> and copy it.</>],
    note: 'Anyone who has this link can see the calendar, so keep it to yourself.',
  },
  {
    id: 'outlook', name: 'Outlook', example: 'https://outlook.office365.com/owa/calendar/…/calendar.ics',
    steps: [<>Open <Out to="https://outlook.office.com/calendar">Outlook on the web</Out>, then <b>Settings</b>, <b>Calendar</b>, <b>Shared calendars</b>.</>, <>Under <b>Publish a calendar</b>, choose your calendar and <b>Can view all details</b>, then <b>Publish</b>.</>, <>Copy the <b>ICS</b> link, not the HTML one.</>],
    note: 'No Publish option? Your company has turned it off, and only its IT team can allow it.',
  },
  { id: 'other', name: 'Other', example: 'https://example.com/calendar.ics', steps: [<>In your calendar’s sharing settings, look for an <b>iCal</b>, <b>ICS</b> or <b>webcal</b> link.</>, <>Copy that link.</>] },
]

function Row({ calendar: c, taken, fail }: { calendar: Calendar; taken: Colour[]; fail: (text: string) => void }) {
  const [sure, setSure] = useState(false)
  /** The next colour that no other calendar has, or simply the next one when all are in use. */
  const at = COLOURS.indexOf(c.colour), others = [...COLOURS.slice(at + 1), ...COLOURS.slice(0, at)], next = others.find((x) => !taken.includes(x)) ?? others[0]
  const change = (data: object) => void request('POST', 'calendars/change', { id: c.id, name: c.name, colour: c.colour, ...data }).catch((e) => fail(message(e)))
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 5000); return () => clearTimeout(t) }, [sure])
  return (
    <li>
      <button className="swatch" data-colour={c.colour} aria-label={`Change the colour of ${c.name}, now ${c.colour}`} title="Change colour" onClick={() => change({ colour: next })} />
      <p><Field id={`calendar-${c.id}`} aria-label="Calendar name" maxLength={NAME_MAX} value={c.name} check={(v) => !!v} onCommit={(name) => change({ name })} /><small className={c.error ? 'bad' : undefined}>{c.error || c.host}</small></p>
      <button className={sure ? 'danger' : ''} onClick={() => (sure ? void request('POST', 'calendars/remove', { id: c.id }).catch((e) => fail(message(e))) : setSure(true))} aria-label={sure ? `Really remove ${c.name}` : `Remove ${c.name}`}>{sure ? 'Really remove?' : 'Remove'}</button>
    </li>
  )
}

export function CalendarsDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), list = useAura((s) => s.calendars?.list ?? [])
  const [kind, setKind] = useState(KINDS[0]), [url, setUrl] = useState(''), [name, setName] = useState(''), [busy, setBusy] = useState(false), [checking, setChecking] = useState(false), [said, setSaid] = useState({ text: '', bad: false })
  useEffect(() => { dialog.current!.showModal() }, [])
  const fail = (text: string) => setSaid({ text, bad: true })
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setSaid({ text: '', bad: false })
    try {
      await request('POST', 'calendars', { url, name, colour: COLOURS.find((c) => !list.some((x) => x.colour === c)) ?? COLOURS[list.length % COLOURS.length] })
      setUrl(''); setName(''); setSaid({ text: 'Calendar added. You can add another one, or close this window.', bad: false })
    } catch (e) { fail(message(e)) }
    setBusy(false)
  }
  const check = async () => { setChecking(true); await request('POST', 'calendars/refresh', {}).catch((e) => fail(message(e))); setChecking(false) }
  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }} aria-labelledby="calendars">
      <div className="sheet">
        <header><h2 id="calendars">Calendars</h2><button onClick={() => dialog.current!.close()}>Close</button></header>
        {!!list.length && <>
          <ul>{list.map((c) => <Row key={c.id} calendar={c} taken={list.map((x) => x.colour)} fail={fail} />)}</ul>
          <p className="hint">Aura checks them every 15 minutes. <button className="text" disabled={checking} onClick={() => void check()}>{checking ? 'Checking' : 'Check now'}</button></p>
        </>}
        <form onSubmit={(e) => void add(e)}>
          <h3>{list.length ? 'Add another calendar' : 'Add a calendar'}</h3>
          <div className="segments" role="group" aria-label="Where the calendar is">{KINDS.map((k) => <button key={k.id} type="button" aria-pressed={k === kind} onClick={() => { setKind(k); setSaid({ text: '', bad: false }) }}>{k.name}</button>)}</div>
          <ol>{kind.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {kind.note && <p className="hint">{kind.note}</p>}
          <label htmlFor="calendar-url">Calendar link</label>
          <input id="calendar-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind.example} inputMode="url" autoCapitalize="off" autoComplete="off" spellCheck={false} />
          <label htmlFor="calendar-name">Name <small>(optional)</small></label>
          <input id="calendar-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Personal, Work, Family" maxLength={NAME_MAX} autoComplete="off" />
          <p role="status" className={said.bad ? 'bad' : 'good'}>{said.text}</p>
          <button className="primary" disabled={busy || !url.trim()}>{busy ? 'Reading the calendar' : 'Add calendar'}</button>
          <small>Aura can only read your calendars, never change them. The link stays on Aura’s server.</small>
        </form>
      </div>
    </dialog>
  )
}
