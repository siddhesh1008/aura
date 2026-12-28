import { useMemo } from 'react'
import { freeId, parseLink, updated, type HomeRoom } from './home'
import { connectable } from './match'
import { RoomCanvas } from './RoomCanvas'
import { saveHome, useAura } from './store'

/** A room sent from Room Designer. Nothing is saved until the person chooses to: any site can link here. */
export function Arrival({ data }: { data: string }) {
  const home = useAura((s) => s.home)!
  const read = useMemo(() => { try { return parseLink(data) } catch (e) { return { error: (e as Error).message } } }, [data])
  if ('error' in read) return <main className="arrival"><div><h1>This room can’t be added</h1><p>{read.error}</p><div className="actions"><a className="button" href="#/home">Go to my home</a></div></div></main>

  const { design, skipped } = read, { name } = design.room
  const old = home.rooms.find((r) => r.room.name.toLowerCase() === name.toLowerCase())
  const keep = (room: HomeRoom) => {
    saveHome({ ...home, rooms: old?.id === room.id ? home.rooms.map((r) => (r.id === room.id ? room : r)) : [...home.rooms, room] })
    // Straight to the room when it is ready to use, or to its devices when some still need choosing.
    const ready = room.items.filter(connectable).every((i) => i.entity)
    useAura.setState({ opened: room.id })
    location.replace(ready ? `#/rooms/${room.id}` : '#/home/setup')
  }
  const add = () => keep({ ...design, id: freeId(name, home.rooms.map((r) => r.id)) })
  return (
    <main className="arrival">
      <div>
        <h1>{old ? `Update ${name}?` : `Add ${name}?`}</h1>
        <p>{old ? `You already have a room called ${name}. Updating it replaces the furniture and keeps the devices it can.` : 'This room comes from Room Designer. You can connect its devices next.'}</p>
        {!!skipped && <p>{skipped} {skipped === 1 ? 'item' : 'items'} will be left out, because this version of Aura doesn’t know {skipped === 1 ? 'it' : 'them'}.</p>}
        <div className="actions">
          {old && <button className="primary" onClick={() => keep(updated(old, design))}>Update room</button>}
          <button className={old ? '' : 'primary'} onClick={add}>{old ? 'Add as a new room' : 'Add room'}</button>
          <a className="button" href="#/home">Cancel</a>
        </div>
      </div>
      <RoomCanvas room={{ ...design, id: 'arrival' }} mood="day" />
    </main>
  )
}
