import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type TLSSocket } from 'node:tls'
import { packet, takePackets } from './mqtt'

/** A pretend Bambu Lab printer, for the tests only. It makes its own certificate each time. */
export async function fakePrinter(first: object, { serial = '01P00A000000001', code = '12345678', port = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'printer-')), file = (n: string) => join(dir, n)
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${serial}`, '-keyout', file('key'), '-out', file('cert')], { stdio: 'ignore' })
  const cert = readFileSync(file('cert'), 'utf8'), sockets = new Set<TLSSocket>(), asked: { topic: string; message: any }[] = []
  let now: object = first
  const send = (s: TLSSocket, message: object) => { const topic = Buffer.from(`device/${serial}/report`); s.write(packet(0x30, Buffer.from([0, topic.length]), topic, Buffer.from(JSON.stringify(message)))) }
  const server = createServer({ key: readFileSync(file('key')), cert }, (s) => {
    let data: Buffer = Buffer.alloc(0)
    s.on('error', () => {}); s.on('close', () => sockets.delete(s))
    s.on('data', (part) => {
      data = takePackets(Buffer.concat([data, part]), (head, body) => {
        if (head >> 4 === 1) s.write(packet(0x20, Buffer.from([0, body.subarray(-code.length).toString() === code ? 0 : 5])))
        else if (head >> 4 === 8) { s.write(packet(0x90, Buffer.from([body[0], body[1], 0]))); sockets.add(s) }
        else if (head >> 4 === 3) {
          const end = 2 + body.readUInt16BE(0), message = JSON.parse(body.subarray(end).toString())
          asked.push({ topic: body.subarray(2, end).toString(), message })
          if (message.pushing?.command === 'pushall') send(s, { print: { ...now, command: 'push_status', msg: 0 } })
          if (message.info?.command === 'get_version') send(s, { info: { command: 'get_version', module: [{ name: 'ota', product_name: 'Bambu Lab X2D' }] } })
        }
      })
    })
  })
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r))
  return {
    cert, serial, code, asked, port: (server.address() as AddressInfo).port,
    /** Sends only what changed, as smaller printers do. */
    change: (part: object) => { now = { ...now, ...part }; for (const s of sockets) send(s, { print: { ...part, command: 'push_status', msg: 1 } }) },
    drop: () => { for (const s of sockets) s.destroy() },
    stop: () => { for (const s of sockets) s.destroy(); server.close() },
  }
}
