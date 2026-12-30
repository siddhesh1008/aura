/**
 * What Aura knows about a 3D printer, whatever its brand. Each brand's connector on the server turns its own data into this,
 * so the pages never have to know which printer they show.
 */
export type Phase = 'idle' | 'preparing' | 'printing' | 'paused' | 'finished' | 'failed' | 'cancelled'
/** In °C. A goal of 0 means it isn't being heated. */
export interface Heat { name: string; now: number; goal: number }
/** `colour` is empty for see-through filament, and `left` is a percentage, if the printer knows it. */
export interface Spool { slot: string; kind: string; colour: string; left: number | null; inUse: boolean }
export interface Feeder { name: string; humidity: number | null; spools: Spool[] }
export interface Report {
  phase: Phase
  /** When this phase began, in milliseconds, if Aura saw it begin. */
  since: number | null
  /** What it is doing right now, or why it has paused. */
  stage: string
  job: string
  percent: number
  layer: number
  layers: number
  /** When the print should be done, in milliseconds. */
  ends: number | null
  heats: Heat[]
  feeders: Feeder[]
  /** Codes of messages on the printer's own screen. */
  notices: { code: string; link: string }[]
}
export interface Printer { id: string; kind: string; name: string; model: string; host: string; online: boolean; lastSeen: number | null; error: string; report: Report | null }

export const PRINTERS_MAX = 20
export const PAUSED_BY_YOU = 'Paused by you'
export const PHASES: Record<Phase, string> = { idle: 'Ready', preparing: 'Getting ready', printing: 'Printing', paused: 'Paused', finished: 'Finished', failed: 'Didn’t finish', cancelled: 'Cancelled' }
export const isBusy = (r: Report | null) => !!r && ['preparing', 'printing', 'paused'].includes(r.phase)

const RECENT = 2 * 3_600_000
/** The printer to mention on the Today page: one that has paused, then one at work, then one that has just stopped. One that has been away for long is left out. */
export function toMention(printers: Printer[], now: Date): Printer | undefined {
  const rank = ({ report: r, online, lastSeen }: Printer) => !r || (!online && now.getTime() - (lastSeen ?? 0) > RECENT) ? 0 : r.phase === 'paused' ? 3 : isBusy(r) ? 2 : ['finished', 'failed'].includes(r.phase) && r.since !== null && now.getTime() - r.since < RECENT ? 1 : 0
  return printers.filter(rank).sort((a, b) => rank(b) - rank(a) || (a.report!.ends ?? Infinity) - (b.report!.ends ?? Infinity))[0]
}

/** "1 h 20 min", rounded up, so it never says 0 while something is left. */
export function leftText(ends: number, now: Date) {
  const mins = Math.max(1, Math.ceil((ends - now.getTime()) / 60_000)), h = Math.floor(mins / 60), m = mins % 60
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ')
}

/** Something worth saying out loud when a printer goes from one phase to another. */
export function newsOf(was: Phase, { name, report }: Printer): { text: string; bad?: boolean } | undefined {
  if (!report || was === report.phase) return
  const { phase, job, stage } = report, busy = ['preparing', 'printing', 'paused'].includes(was)
  if (phase === 'paused' && stage !== PAUSED_BY_YOU) return { text: `${name} has paused${stage ? `: ${stage.charAt(0).toLowerCase()}${stage.slice(1)}` : ' and may need you'}.`, bad: true }
  if (busy && phase === 'finished') return { text: `${name} has finished${job ? ` “${job}”` : ' printing'}.` }
  if (busy && phase === 'failed') return { text: `${name} didn’t finish${job ? ` “${job}”` : ' its print'}.`, bad: true }
}
