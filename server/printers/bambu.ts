import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import type { ConnectionOptions } from 'node:tls'
import { PAUSED_BY_YOU, type Feeder, type Heat, type Phase, type Report, type Spool } from '../../src/printer'
import { BAMBU_CA } from './bambu-ca'
import { PrinterProblem, type Connector } from './connector'
import { openMqtt, Refused } from './mqtt'

/** How to reach a printer. The tests use their own. Some printers never answer a TLS 1.3 greeting, so this stays at 1.2. */
export const dial: ConnectionOptions = { port: 8883, ca: BAMBU_CA, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' }
const RETRY = [2, 5, 15, 30, 60].map((s) => s * 1000), AFTER_REFUSAL = 5 * 60_000

type Loose = Record<string, any>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null }
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isObject) : [])

/** Some printers only send what has changed. Lists of numbered parts are matched by their number. */
export function merge(old: any, next: any): any {
  if (isObject(old) && isObject(next)) { const all = { ...old }; for (const k in next) all[k] = merge(old[k], next[k]); return all }
  if (Array.isArray(old) && Array.isArray(next) && next.length && next.every((n) => isObject(n) && n.id !== undefined)) {
    const all = [...old]
    // A slot that only gives its number has been emptied.
    for (const n of next) { const at = all.findIndex((o) => String(o?.id) === String(n.id)); if (at < 0) all.push(n); else all[at] = Object.keys(n).length > 1 ? merge(all[at], n) : n }
    return all
  }
  return next
}

const PHASE: Record<string, Phase> = { PREPARE: 'preparing', SLICING: 'preparing', RUNNING: 'printing', PAUSE: 'paused', FINISH: 'finished', FAILED: 'failed' }
const CANCELLED = 0x0300400c
const STAGES: Record<number, string> = {
  1: 'Levelling the bed', 2: 'Heating the bed', 3: 'Checking for vibration', 4: 'Changing filament', 5: 'Paused by the print file', 6: 'The filament has run out', 7: 'Heating the nozzle', 8: 'Calibrating the filament', 9: 'Scanning the bed', 10: 'Checking the first layer',
  11: 'Checking the plate', 13: 'Finding its position', 14: 'Cleaning the nozzle', 16: PAUSED_BY_YOU, 17: 'The front cover has come off', 19: 'Calibrating the filament', 20: 'There is a problem with the nozzle’s heating', 21: 'There is a problem with the bed’s heating', 22: 'Unloading filament',
  23: 'The motors have skipped a step', 24: 'Loading filament', 25: 'Calibrating the motors', 26: 'The AMS has been disconnected', 27: 'A fan is too slow', 28: 'There is a problem with the chamber’s temperature', 29: 'Cooling the chamber', 30: 'Paused by the print file', 32: 'Filament has built up on the nozzle',
  33: 'There is a problem with the cutter', 34: 'There is a problem with the first layer', 35: 'The nozzle is blocked', 39: 'Aligning the nozzles', 40: 'Levelling the bed', 47: 'Levelling the bed', 48: 'Levelling the bed', 49: 'Heating the chamber', 50: 'Cooling the bed', 51: 'Printing calibration lines', 52: 'Checking the filament',
  54: 'Heating the bed', 58: 'Warming up', 63: 'Heating the chamber', 64: 'Preparing the nozzle', 65: 'Checking the nozzle', 66: 'Cleaning the air', 69: 'Cooling the nozzle', 73: 'Checking the plate', 74: 'Checking the bed', 75: 'Checking the bed', 76: 'Getting the filament flowing', 77: 'Preparing the AMS', 82: 'Heating the bed',
}

/** Newer models pack the goal and the measured temperature into one number. */
const heat = (name: string, packed: unknown, now?: unknown, goal?: unknown): Heat[] => {
  const p = num(packed), n = num(now)
  return p !== null ? [{ name, now: p & 0xffff, goal: (p >>> 16) & 0xffff }] : n !== null ? [{ name, now: Math.round(n), goal: Math.round(num(goal) ?? 0) }] : []
}

function readHeats(p: Loose): Heat[] {
  const nozzles = list(p.device?.extruder?.info), side = (id: number) => nozzles.find((n) => num(n.id) === id)?.temp
  return [
    ...(nozzles.length > 1 ? [...heat('Left nozzle', side(1)), ...heat('Right nozzle', side(0))] : heat('Nozzle', side(0), p.nozzle_temper, p.nozzle_target_temper)),
    ...heat('Bed', p.device?.bed?.info?.temp, p.bed_temper, p.bed_target_temper),
    ...heat('Chamber', p.device?.ctc?.info?.temp),
  ]
}

/** The slot that feeds the nozzle at work, as the number of its AMS and its place in it. */
function feeding(p: Loose): [number, number] | undefined {
  const state = num(p.device?.extruder?.state), from = num(list(p.device?.extruder?.info).find((n) => num(n.id) === (((state ?? 0) >> 4) & 15))?.snow)
  if (from !== null) return from === 0xffff || from === 0xff ? undefined : [from >> 8, from & 0xff]
  const tray = num(p.ams?.tray_now)
  return tray === null || tray === 255 ? undefined : tray >= 80 ? [tray, 0] : [tray >> 2, tray & 3]
}

function readFeeders(p: Loose, busy: boolean): Feeder[] {
  const now = busy ? feeding(p) : undefined, units = list(p.ams?.ams), there = typeof p.ams?.tray_exist_bits === 'string' ? parseInt(p.ams.tray_exist_bits, 16) : NaN
  const spool = (t: Loose, slot: string, inUse: boolean): Spool[] => {
    const kind = String(t.tray_sub_brands || t.tray_type || '').trim().slice(0, 40), [, rgb, alpha] = /^([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(t.tray_color ?? '')) ?? [], left = num(t.remain)
    return kind ? [{ slot, kind, colour: rgb && alpha !== '00' ? `#${rgb.toLowerCase()}` : '', left: left !== null && left >= 0 && left <= 100 ? left : null, inUse }] : []
  }
  const small = units.filter((u) => num(u.id)! < 80)
  const feeders = units.map((u): Feeder => {
    const id = num(u.id) ?? 0, single = id >= 80, wet = num(u.humidity_raw), letter = String.fromCharCode(65 + (single ? id - 128 : id))
    return {
      name: single ? 'AMS HT' : small.length > 1 ? `AMS ${letter}` : 'AMS', humidity: wet !== null && wet > 0 && wet <= 100 ? wet : null,
      spools: list(u.tray).flatMap((t) => { const at = num(t.id) ?? 0; return !single && there >= 0 && !(there & (1 << (id * 4 + at))) ? [] : spool(t, single ? `HT ${letter}` : `${letter}${at + 1}`, now?.[0] === id && now[1] === at) }),
    }
  })
  const loose = [...list(p.vir_slot), ...(isObject(p.vt_tray) && !p.vir_slot ? [p.vt_tray] : [])].flatMap((t) => spool(t, 'Outside', !!now && now[0] === num(t.id)))
  return [...feeders, ...(loose.length ? [{ name: 'Spool holder', humidity: null, spools: loose }] : [])]
}

/** Turns the printer's own data into Aura's. `was` is the report before it. */
export function readBambu(p: Loose, was: Report | null, now: number): Report {
  const error = num(p.print_error) ?? 0, state = PHASE[String(p.gcode_state)] ?? 'idle'
  // The reason for stopping is only there for a few seconds.
  const phase = state === 'failed' && (error === CANCELLED || was?.phase === 'cancelled') ? 'cancelled' : state, busy = ['preparing', 'printing', 'paused'].includes(phase)
  const mins = num(p.mc_remaining_time), counting = busy && phase !== 'paused' && mins !== null && mins > 0
  const guess = counting ? now + mins * 60_000 : null
  const hex = (n: number) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0'), dashed = (s: string) => s.match(/.{4}/g)!.join('-')
  // 4 is for your information only, such as a finished print.
  const codes = [...(error && error !== CANCELLED ? [dashed(hex(error))] : []), ...list(p.hms).flatMap((h) => { const a = num(h.attr), c = num(h.code); return a && c && c >>> 16 !== 4 ? [dashed(hex(a) + hex(c))] : [] })]
  return {
    phase, since: was ? (was.phase === phase ? was.since : now) : null,
    stage: busy ? STAGES[num(p.stg_cur) ?? 0] ?? '' : '',
    job: String(p.subtask_name || p.gcode_file || '').split('/').at(-1)!.replace(/(\.gcode)?\.3mf$|\.gcode$/i, '').trim().slice(0, 120),
    percent: phase === 'finished' ? 100 : Math.min(100, Math.max(0, Math.round(num(p.mc_percent) ?? 0))), layer: num(p.layer_num) ?? 0, layers: num(p.total_layer_num) ?? 0,
    // The printer counts in whole minutes. Small differences would only make the time jump back and forth.
    ends: guess !== null && was?.ends != null && Math.abs(guess - was.ends) < 90_000 ? was.ends : guess,
    heats: readHeats(p), feeders: readFeeders(p, busy), notices: [...new Set(codes)].slice(0, 10).map((code) => ({ code, link: 'https://wiki.bambulab.com/en/hms/home' })),
  }
}

function explain(e: (Error & { code?: string }) | undefined, host: string): string {
  if (e instanceof Refused) return 'The printer doesn’t accept the access code. Look it up on the printer’s screen, because it may have changed.'
  if (e instanceof PrinterProblem) return e.message
  if (/CERT|SELF_SIGNED|ISSUER|SIGNATURE/.test(e?.code ?? '')) return `The device at ${host} can’t prove that it’s a Bambu Lab printer. Check the IP address.`
  return `Aura can’t reach a printer at ${host}. Check that it’s switched on, and that the IP address is right.`
}

export const bambu: Connector = {
  read(input) {
    const [host, serial, code] = [input?.host, input?.serial, input?.code].map((v) => String(v ?? '').trim())
    if (!isIP(host) && !/^(?=.*[a-z])[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i.test(host)) throw new PrinterProblem(400, 'Enter the printer’s IP address, such as 192.168.1.40.')
    if (!/^[a-z0-9]{12,20}$/i.test(serial)) throw new PrinterProblem(400, 'Enter the whole serial number. It has only letters and digits, usually 15 of them.')
    if (!/^[\x21-\x7e]{4,64}$/.test(code)) throw new PrinterProblem(400, 'Enter the access code from the printer’s screen. It usually has 8 characters.')
    return { host, serial: serial.toUpperCase(), code }
  },
  key: ({ serial }) => serial,
  open({ host, serial, code }, on) {
    let data: Loose = {}, report: Report | null = null, model = '', tries = 0, closed = false, retry: NodeJS.Timeout | undefined, link: ReturnType<typeof openMqtt> | undefined
    const start = () => {
      let online = false, whole = false
      const mine = link = openMqtt({
        tls: {
          ...dial, host, servername: serial,
          // The certificate is made out to the serial number, not to an address.
          checkServerIdentity: (_host, { subject }) => { const name = String(subject?.CN ?? ''); return /^[A-Z0-9]{15}$/.test(name) && name !== serial ? new PrinterProblem(502, 'The printer at that address has another serial number. Check both.') : undefined },
        },
        id: `aura-${randomBytes(6).toString('hex')}`, user: 'bblp', password: code, topic: `device/${serial}/report`,
        // These two questions are all Aura ever sends to the printer.
        onReady: () => {
          mine.publish(`device/${serial}/request`, { pushing: { sequence_id: '0', command: 'pushall' } })
          mine.publish(`device/${serial}/request`, { info: { sequence_id: '0', command: 'get_version' } })
        },
        onMessage: (text) => {
          let m: any
          try { m = JSON.parse(text) } catch { return }
          if (m?.info?.command === 'get_version') { const name = list(m.info.module).find((x) => x.name === 'ota')?.product_name; if (typeof name === 'string' && name) model = name.slice(0, 40) } else if (m?.print?.command === 'push_status') {
            const full = !m.print.msg
            data = full ? m.print : merge(data, m.print)
            whole ||= full || 'gcode_state' in data
            if (!whole) return
            online = true; tries = 0
            report = readBambu(data, report, Date.now())
          } else return
          if (online) on({ online, error: '', model, report })
        },
        onClose: (e) => {
          if (closed) return
          on({ online: false, error: explain(e, host), model, report })
          // Asking again and again with a wrong code could lock Aura out.
          if (!closed) retry = setTimeout(start, e instanceof Refused ? AFTER_REFUSAL : RETRY[Math.min(tries++, RETRY.length - 1)]).unref()
        },
      })
    }
    start()
    return { close: () => { closed = true; clearTimeout(retry); link?.close() } }
  },
}
