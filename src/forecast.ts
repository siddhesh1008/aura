import type { Mood } from './model'
import type { Day } from './outside'

export const dayOf = (date: string) => new Date(date)

/** Day, dusk or night where the weather is from, as long as its sunrises are known. */
export function moodAt(sun: [number, number][], now: Date): Mood | undefined {
  const t = now.getTime(), near = 40 * 60_000
  if (!sun.length || t < sun[0][0] - 86_400_000 || t > sun.at(-1)![1] + 43_200_000) return
  return sun.some((times) => times.some((s) => Math.abs(t - s) <= near)) ? 'dusk' : sun.some(([up, down]) => t > up && t < down) ? 'day' : 'night'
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
