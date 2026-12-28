/** One day of the weather forecast, as Aura's server passes it on. */
export interface Day { date: string; condition: string; high: number | null; low: number | null }
export interface Forecast { /** The weather entity it belongs to. */ id: string; days: Day[] }

const DAYS_MAX = 10
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Reads Home Assistant's daily forecast, or its half-day one, which lists each day and night apart. */
export function readForecast(raw: unknown): Day[] {
  const days = new Map<string, Day>()
  for (const f of Array.isArray(raw) ? raw : []) {
    if (typeof f?.datetime !== 'string' || Number.isNaN(Date.parse(f.datetime))) continue
    const key = f.datetime.slice(0, 10), known = days.get(key), condition = String(f.condition ?? '')
    if (typeof f.is_daytime !== 'boolean') { if (!known) days.set(key, { date: f.datetime, condition, high: num(f.temperature), low: num(f.templow) }) }
    else if (f.is_daytime) days.set(key, { date: f.datetime, condition, high: num(f.temperature), low: known?.low ?? null })
    else days.set(key, known ? { ...known, low: num(f.temperature) } : { date: f.datetime, condition, high: null, low: num(f.temperature) })
  }
  return [...days.values()].slice(0, DAYS_MAX)
}

/** The calendar day a forecast is for. Some services write a bare date as midnight in Greenwich, which is the evening before in America. */
export function dayOf(date: string): Date {
  const bare = /^(\d{4})-(\d\d)-(\d\d)T00:00(:00(\.0+)?)?(Z|\+00:00)$/.exec(date)
  const d = bare ? new Date(+bare[1], +bare[2] - 1, +bare[3]) : new Date(date)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Today's forecast, if there is one, and the days after it. */
export function fromToday(days: Day[], now: Date) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return { today: days.find((d) => dayOf(d.date).getTime() === today), next: days.filter((d) => dayOf(d.date).getTime() > today) }
}

export function greeting(now: Date) {
  const h = now.getHours()
  return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 18 ? 'Good afternoon' : 'Good evening'
}
