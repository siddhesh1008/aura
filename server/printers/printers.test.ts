import { afterEach, expect, test, vi } from 'vitest'
import { newsOf, toMention, type Printer, type Report } from '../../src/printer'
import { createPrinters } from './index'
import { bambu, dial, merge, readBambu } from './bambu'
import { fakePrinter } from './fake'
import { packet, takePackets } from './mqtt'
import sample from './x2d.sample.json'

const T = Date.UTC(2026, 11, 30, 16), real = { ...dial }, open: (() => void)[] = []
afterEach(() => { open.splice(0).forEach((f) => f()); Object.assign(dial, real) })

test('reads an X2D’s report', () => {
  const r = readBambu(sample, null, T)
  expect(r).toMatchObject({ phase: 'printing', stage: '', job: 'Build Plate Cleaner Trays - A1 Mini', percent: 98, layer: 129, layers: 140, ends: T + 120_000, since: null })
  expect(r.heats).toEqual([{ name: 'Left nozzle', now: 250, goal: 250 }, { name: 'Right nozzle', now: 50, goal: 0 }, { name: 'Bed', now: 70, goal: 70 }, { name: 'Chamber', now: 38, goal: 0 }])
  expect(r.feeders).toHaveLength(1)
  expect(r.feeders[0]).toMatchObject({ name: 'AMS', humidity: 12 })
  expect(r.feeders[0].spools.map((s) => [s.slot, s.kind, s.colour, s.left, s.inUse])).toEqual([['A1', 'PLA', '#161616', null, false], ['A2', 'PETG', '#161616', null, true], ['A3', 'PLA', '#ffffff', null, false], ['A4', 'ABS', '#161616', null, false]])
  expect(r.notices.map((n) => n.code)).toEqual(['0500-0600-0002-0070'])
})

test('follows a print from start to end', () => {
  const at = (part: object, was: Report | null, now = T) => readBambu(merge(sample, part), was, now)
  const printing = at({}, null), later = at({}, printing, T + 30_000)
  expect(later.ends).toBe(printing.ends)
  expect(at({ mc_remaining_time: 60 }, printing).ends).toBe(T + 3_600_000)
  const paused = at({ gcode_state: 'PAUSE', stg_cur: 6 }, printing, T + 5)
  expect(paused).toMatchObject({ phase: 'paused', stage: 'The filament has run out', since: T + 5, ends: null })
  expect(at({ gcode_state: 'FINISH', mc_percent: 99 }, printing)).toMatchObject({ phase: 'finished', percent: 100, stage: '' })
  const cancelled = at({ gcode_state: 'FAILED', print_error: 50348044 }, printing)
  expect(cancelled.phase).toBe('cancelled')
  expect(at({ gcode_state: 'FAILED', print_error: 0 }, cancelled).phase).toBe('cancelled')
  expect(at({ gcode_state: 'FAILED' }, printing).phase).toBe('failed')
  expect(readBambu({}, null, T)).toMatchObject({ phase: 'idle', heats: [], feeders: [], notices: [] })
  expect(readBambu({ gcode_state: 'RUNNING', nozzle_temper: 219.8, nozzle_target_temper: 220, bed_temper: 60 }, null, T).heats).toEqual([{ name: 'Nozzle', now: 220, goal: 220 }, { name: 'Bed', now: 60, goal: 0 }])

  const p = (report: Report): Printer => ({ id: 'a', kind: 'bambu', name: 'X2D', model: '', host: '', online: true, lastSeen: null, error: '', report })
  expect(newsOf('printing', p(paused))).toEqual({ text: 'X2D has paused: the filament has run out.', bad: true })
  expect(newsOf('printing', p(at({ gcode_state: 'PAUSE', stg_cur: 16 }, printing)))).toBeUndefined()
  expect(newsOf('printing', p(at({ gcode_state: 'FINISH' }, printing)))?.text).toBe('X2D has finished “Build Plate Cleaner Trays - A1 Mini”.')
  expect(newsOf('printing', p(cancelled))).toBeUndefined()
  const done = p(at({ gcode_state: 'FINISH' }, printing))
  expect(toMention([done, p(paused), p(printing)], new Date(T))?.report?.phase).toBe('paused')
  expect(toMention([done], new Date(T + 3_600_000))).toBe(done)
  expect(toMention([done], new Date(T + 3 * 3_600_000))).toBeUndefined()
  const away = { ...p(printing), online: false, lastSeen: T }
  expect(toMention([away], new Date(T + 60_000))).toBe(away)
  expect(toMention([away], new Date(T + 3 * 3_600_000))).toBeUndefined()
})

test('puts partial reports and split packets together', () => {
  expect(merge({ a: 1, ams: { ams: [{ id: '0', tray: [{ id: '0', tray_type: 'PLA', remain: 5 }, { id: '1', tray_type: 'ABS' }] }] } }, { ams: { ams: [{ id: '0', tray: [{ id: '0', remain: 4 }, { id: '1' }] }] } })).toEqual({ a: 1, ams: { ams: [{ id: '0', tray: [{ id: '0', tray_type: 'PLA', remain: 4 }, { id: '1' }] }] } })
  expect(merge({ hms: [{ attr: 1, code: 1 }] }, { hms: [] })).toEqual({ hms: [] })
  const whole = Buffer.concat([packet(0x30, Buffer.alloc(20_000, 7)), packet(0xd0)]), got: number[] = []
  let left: Buffer = Buffer.alloc(0)
  for (let i = 0; i < whole.length; i += 999) left = takePackets(Buffer.concat([left, whole.subarray(i, i + 999)]), (_h, b) => got.push(b.length))
  expect([got, left.length]).toEqual([[20_000, 0], 0])
  expect(() => takePackets(Buffer.from([0x30, 255, 255, 255, 255, 1]), () => {})).toThrow()
})

const setUp = async () => {
  const printer = await fakePrinter(sample), saved: any[] = [], input = { kind: 'bambu', host: '127.0.0.1', serial: printer.serial.toLowerCase(), code: printer.code }
  Object.assign(dial, { port: printer.port, ca: printer.cert })
  const start = (stored?: unknown) => { const p = createPrinters(stored, (d) => saved.push(structuredClone(d)), () => {}); open.push(p.close); return p }
  open.push(printer.stop)
  return { printer, saved, input, start }
}

test('connects, follows changes, and keeps the access code to itself', async () => {
  const { printer, saved, input, start } = await setUp(), printers = start()
  await printers.add(input)
  await vi.waitFor(() => expect(printers.view()[0]).toMatchObject({ name: 'Bambu Lab X2D', online: true, report: { percent: 98 } }))
  for (const secret of [printer.code, printer.serial]) expect(JSON.stringify(printers.view())).not.toContain(secret)
  expect(printer.asked.map((a) => a.message.pushing?.command ?? a.message.info?.command)).toEqual(['pushall', 'get_version'])
  printer.change({ gcode_state: 'FINISH' })
  await vi.waitFor(() => expect(printers.view()[0].report).toMatchObject({ phase: 'finished', layers: 140 }))
  await printers.add({ ...input, name: 'Workshop' })
  expect(printers.view()).toHaveLength(1)
  printers.change({ id: printers.view()[0].id, name: 'Garage' })
  const again = start(saved.at(-1))
  await vi.waitFor(() => expect(again.view()[0]).toMatchObject({ name: 'Garage', online: true }))
  printer.drop()
  await vi.waitFor(() => expect(again.view()[0]).toMatchObject({ online: false, report: { phase: 'finished' } }))
  await vi.waitFor(() => expect(again.view()[0].online).toBe(true), { timeout: 4000 })
  again.remove({ id: again.view()[0].id })
  expect(saved.at(-1)).toEqual([])
})

test('explains what is wrong when a printer can’t be added', async () => {
  const { printer, input, start } = await setUp(), printers = start(), { serial } = printer
  await expect(printers.add({ ...input, code: '87654321' })).rejects.toThrow('access code')
  await expect(printers.add({ ...input, serial: `${serial.slice(0, -1)}2` })).rejects.toThrow('another serial number')
  await expect(printers.add({ ...input, host: 'http://x/' })).rejects.toThrow('IP address')
  await expect(printers.add({ ...input, kind: 'constructor' })).rejects.toThrow('kind of printer')
  Object.assign(dial, { ca: real.ca })
  await expect(printers.add(input)).rejects.toThrow('can’t prove')
  printer.stop()
  await expect(printers.add(input)).rejects.toThrow('can’t reach')
  expect(printers.view()).toEqual([])
  expect(() => bambu.read({ host: '192.168.1.4', serial: '01P00A000000001', code: 'a b c d' })).toThrow('access code')
})
