import { mdiArrowLeft, mdiCheck, mdiClose, mdiDelete, mdiPlus } from '@mdi/js'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Controls'
import { byTime, isDue, isTime, LINE_MAX, newId, nextHour, NOTE_MAX, whenText, type Day, type List, type Memo } from './day'
import { editDay, say } from './store'

/** Takes something off a list, with a way back. */
function remove<L extends List>(list: L, item: Day[L][number], index: number, text: string) {
  editDay({ list, drop: item.id })
  say(text, { undo: () => editDay({ list, put: item, index } as Parameters<typeof editDay>[0]) })
}

export function Tasks({ tasks }: { tasks: Day['tasks'] }) {
  const [text, setText] = useState(''), open = tasks.filter((t) => !t.done), done = tasks.filter((t) => t.done)
  const add = (e: React.FormEvent) => { e.preventDefault(); if (text.trim()) { editDay({ list: 'tasks', put: { id: newId(), text: text.trim(), done: false } }); setText('') } }
  const clear = () => {
    const gone = done.map((put) => ({ put, index: tasks.indexOf(put) }))
    for (const { put } of gone) editDay({ list: 'tasks', drop: put.id })
    say(`Cleared ${gone.length} done ${gone.length === 1 ? 'task' : 'tasks'}.`, { undo: () => { for (const g of gone) editDay({ list: 'tasks', ...g }) } })
  }
  return (
    <section className="panel tasks" aria-labelledby="tasks">
      <header><h2 id="tasks">To-do</h2>{!!done.length && <button className="text" onClick={clear}>Clear done</button>}{!!tasks.length && <span className="num">{done.length}/{tasks.length}</span>}</header>
      <ul className="lines">
        {[...open, ...done].map((t) => (
          <li key={t.id}>
            <label><input type="checkbox" checked={t.done} onChange={() => editDay({ list: 'tasks', put: { ...t, done: !t.done } })} /><span>{t.text}</span></label>
            <button className="icon" aria-label={`Remove ${t.text}`} onClick={() => remove('tasks', t, tasks.indexOf(t), 'Task removed.')}><Icon path={mdiClose} /></button>
          </li>
        ))}
        {!tasks.length && <li className="hint">Nothing to do. Add your first task below.</li>}
      </ul>
      <form className="add" onSubmit={add}><input value={text} onChange={(e) => setText(e.target.value)} maxLength={LINE_MAX} placeholder="Add a task" aria-label="New task" autoComplete="off" /><button className="icon" aria-label="Add task"><Icon path={mdiPlus} /></button></form>
    </section>
  )
}

export function Reminders({ reminders, now }: { reminders: Day['reminders']; now: Date }) {
  const [text, setText] = useState(''), [at, setAt] = useState<string>(), when = at ?? nextHour(now)
  const add = (e: React.FormEvent) => { e.preventDefault(); if (text.trim() && isTime(when)) { editDay({ list: 'reminders', put: { id: newId(), text: text.trim(), at: when } }); setText(''); setAt(undefined) } }
  return (
    <section className="panel reminders" aria-labelledby="reminders">
      <header><h2 id="reminders">Reminders</h2>{!!reminders.length && <span className="num">{reminders.length}</span>}</header>
      <ul className="lines">
        {reminders.toSorted(byTime).map((r) => (
          <li key={r.id} className={isDue(r, now) ? 'due' : undefined}>
            <p><small className="num">{isDue(r, now) && 'Due '}{whenText(r.at, now)}</small><span>{r.text}</span></p>
            <button className="icon" aria-label={`Done: ${r.text}`} title="Done" onClick={() => remove('reminders', r, reminders.indexOf(r), 'Reminder done.')}><Icon path={mdiCheck} /></button>
          </li>
        ))}
        {!reminders.length && <li className="hint">No reminders. Add one with a time below.</li>}
      </ul>
      <form className="add" onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={LINE_MAX} placeholder="Remind me to" aria-label="New reminder" autoComplete="off" />
        {!!text.trim() && <input type="datetime-local" className="num" value={when} onChange={(e) => setAt(e.target.value)} aria-label="When" required />}
        <button className="icon" aria-label="Add reminder"><Icon path={mdiPlus} /></button>
      </form>
    </section>
  )
}

/** Saves a moment after the typing stops, and when the note is closed. */
function Editor({ note, onClose, onRemove }: { note: Memo; onClose: () => void; onRemove: () => void }) {
  const [text, setText] = useState(note.text), saved = useRef(note.text), latest = useRef(text)
  latest.current = text
  const save = () => { const t = latest.current; if (t.trim() && t !== saved.current) { saved.current = t; editDay({ list: 'notes', put: { id: note.id, text: t, edited: Date.now() } }) } }
  useEffect(() => { const t = setTimeout(save, 700); return () => clearTimeout(t) }, [text])
  useEffect(() => { addEventListener('pagehide', save); return () => { removeEventListener('pagehide', save); save() } }, [])
  return (
    <section className="panel notes" aria-label="Note">
      <header><button className="text" onClick={onClose}><Icon path={mdiArrowLeft} />All notes</button><button className="icon" aria-label="Remove note" onClick={() => { saved.current = latest.current; onRemove() }}><Icon path={mdiDelete} /></button></header>
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={NOTE_MAX} placeholder="Write anything" aria-label="Note text" />
    </section>
  )
}

export function Notes({ notes }: { notes: Day['notes'] }) {
  const [open, setOpen] = useState<Memo>()
  if (open) return <Editor key={open.id} note={open} onClose={() => setOpen(undefined)} onRemove={() => { const i = notes.findIndex((n) => n.id === open.id); if (i >= 0) remove('notes', notes[i], i, 'Note removed.'); setOpen(undefined) }} />
  return (
    <section className="panel notes" aria-labelledby="notes">
      <header><h2 id="notes">Notes</h2>{!!notes.length && <span className="num">{notes.length}</span>}</header>
      <ul className="lines">
        {notes.toSorted((a, b) => b.edited - a.edited).map((n) => {
          const [title, ...rest] = n.text.trim().split('\n')
          return <li key={n.id}><button className="memo" onClick={() => setOpen(n)}><b>{title}</b><small>{rest.join(' ').trim() || new Date(n.edited).toLocaleDateString([], { day: 'numeric', month: 'short' })}</small></button></li>
        })}
        {!notes.length && <li className="hint">No notes yet. Jot something down.</li>}
      </ul>
      <button className="new" onClick={() => setOpen({ id: newId(), text: '', edited: 0 })}>New note<Icon path={mdiPlus} /></button>
    </section>
  )
}
