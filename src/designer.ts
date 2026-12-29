import { useEffect, useState } from 'react'
import { useAura } from './store'

/** Where Room Designer runs. It is a separate app, and each browser remembers its address. */
const KEY = 'aura-room-designer', PORT = '5183'

/** Turns what people type into an address, or nothing if it can't be one. */
export function designerUrl(input: string): string {
  const text = input.trim(), typed = /^https?:\/\//i.test(text)
  if (!text || (!typed && text.includes('://'))) return ''
  try {
    const url = new URL(typed ? text : `http://${text}`)
    if (url.username || url.password) return ''
    if (!typed && !url.port) url.port = PORT
    return url.origin
  } catch { return '' }
}
const stored = () => { try { return designerUrl(localStorage.getItem(KEY) ?? '') } catch { return '' } }

export function useDesigner() {
  const [url, setUrl] = useState(() => stored() || `http://${location.hostname}:${PORT}`), [found, setFound] = useState<boolean>()
  useEffect(() => {
    let over = false
    setFound(undefined)
    // The answer can't be read from another address, but getting one means something is running there.
    const look = () => fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(4000) }).then(() => true, () => false).then((ok) => { if (!over) setFound(ok) })
    void look()
    // People start it in another window and come back here.
    addEventListener('focus', look)
    return () => { over = true; removeEventListener('focus', look) }
  }, [url])
  const save = (input: string) => { const next = designerUrl(input); if (next) { setUrl(next); try { localStorage.setItem(KEY, next) } catch { /* storage is blocked: it lasts until the page closes */ } } }
  const weather = useAura((s) => s.weather), { place } = weather ?? {}
  /** Tells Room Designer where to send the finished room, and which town's weather belongs in its windows. */
  const link = `${url}/#${new URLSearchParams({ aura: location.origin, ...(place ? { place: place.name, lat: String(place.lat), lon: String(place.lon), ...(weather!.fahrenheit ? { unit: 'f' } : {}) } : {}) })}`
  return { url, found, save, link }
}
