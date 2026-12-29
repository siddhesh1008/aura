import { useEffect, useRef, useState, type RefObject } from 'react'
import { moodOf, skyOf } from './entities'
import { moodAt } from './forecast'
import type { Mood } from './model'
import type { HomeRoom } from './home'
import type { Entities } from './protocol'
import { RoomView, type Look, type Spot } from './scene/view'
import { useAura } from './store'

/** Day, dusk or night right now. */
export function useMood(): Mood {
  const daylight = useAura((s) => s.home?.daylight ?? 'auto'), sun = useAura((s) => s.entities['sun.sun']), outside = useAura((s) => s.weather?.now)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])
  return daylight === 'auto' ? moodAt(outside?.sun ?? [], now) ?? moodOf(sun, now) : daylight
}
const lookOf = (condition: string | undefined, entities: Entities, mood: Mood): Look => ({ mood, entities, sky: skyOf(condition, mood) })

interface Props { room: HomeRoom; mood: Mood; pad?: number; shadows?: number; mark?: string; view?: RefObject<RoomView | null>; onMove?: (s: Spot[]) => void }

export function RoomCanvas({ room, mood, pad = 0.12, shadows = 3, mark = '', view, onMove }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), own = useRef<RoomView | null>(null)
  const entities = useAura((s) => s.entities), condition = useAura((s) => s.weather?.now?.condition)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let v: RoomView
    try { v = new RoomView(canvas.current!, room, { pad, shadows }) } catch { setFailed(true); return }
    v.onMove = onMove
    own.current = v; if (view) view.current = v
    v.setLook(lookOf(useAura.getState().weather?.now?.condition, useAura.getState().entities, mood))
    return () => { v.destroy(); own.current = null; if (view) view.current = null }
  }, [room])
  useEffect(() => { own.current?.setLook(lookOf(condition, entities, mood)) }, [room, condition, entities, mood])
  useEffect(() => { own.current?.mark(mark) }, [room, mark])
  return failed ? <p className="no3d">This browser can’t draw 3D rooms. The controls still work.</p> : <canvas ref={canvas} aria-hidden="true" />
}
