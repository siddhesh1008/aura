import { fetchOutside, readPlace, type Outside, type Place } from '../src/outside'
import type { WeatherNow } from '../src/protocol'

const EVERY = 15 * 60_000, AFTER_ERROR = 2 * 60_000, STALE = 2 * 3_600_000

/** Keeps the weather of the chosen town up to date. */
export function createOutside(stored: any, save: (data: { place: Place | null; fahrenheit: boolean }) => void, changed: () => void) {
  let place = readPlace(stored?.place), fahrenheit = stored?.fahrenheit === true
  let now: Outside | null = null, read = 0, error = '', closed = false, timer: NodeJS.Timeout | undefined
  const refresh = async () => {
    clearTimeout(timer)
    const asked = place, unit = fahrenheit
    if (!asked || closed) return
    let next: Outside | undefined, problem = ''
    try { next = await fetchOutside(asked, unit) } catch (e) { problem = (e as Error).message }
    // Another town may have been chosen in the meantime.
    if (closed || asked !== place || unit !== fahrenheit) return
    if (next) { now = next; read = Date.now() } else if (Date.now() - read > STALE) now = null
    error = problem
    clearTimeout(timer)
    timer = setTimeout(() => void refresh(), next ? EVERY : AFTER_ERROR).unref()
    changed()
  }
  void refresh()
  return {
    view: (): WeatherNow => ({ place: place ?? null, fahrenheit, now, error }),
    change: async (data: any) => {
      const next = data?.place === null ? undefined : readPlace(data?.place)
      if (data?.place !== null && !next) return false
      place = next; fahrenheit = data.fahrenheit === true
      save({ place: place ?? null, fahrenheit })
      now = null; read = 0; error = ''; clearTimeout(timer)
      changed()
      await refresh()
      return true
    },
    close: () => { closed = true; clearTimeout(timer) },
  }
}
