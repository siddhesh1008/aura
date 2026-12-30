import { connect, type ConnectionOptions } from 'node:tls'

/** Just enough of MQTT 3.1.1 to follow one topic over an encrypted connection. */
export class Refused extends Error {}
interface Options { tls: ConnectionOptions; id: string; user: string; password: string; topic: string; onReady(): void; onMessage(text: string): void; onClose(error?: Error): void }

const KEEP_ALIVE = 30, SILENCE = 70_000, MESSAGE_MAX = 4_000_000
const text = (s: string) => { const b = Buffer.from(s), size = Buffer.alloc(2); size.writeUInt16BE(b.length); return Buffer.concat([size, b]) }
export function packet(head: number, ...parts: Buffer[]) {
  const body = Buffer.concat(parts), size: number[] = []
  let left = body.length
  do { size.push((left % 128) | (left > 127 ? 128 : 0)); left = Math.floor(left / 128) } while (left)
  return Buffer.concat([Buffer.from([head, ...size]), body])
}

/** Takes whole packets off the front of what has arrived. */
export function takePackets(data: Buffer, use: (head: number, body: Buffer) => void): Buffer {
  for (;;) {
    let size = 0, at = 1
    for (; ; at++) {
      if (at >= data.length) return data
      size += (data[at] & 127) * 128 ** (at - 1)
      if (!(data[at] & 128)) break
      if (at === 4) throw new Error('unreadable')
    }
    if (size > MESSAGE_MAX) throw new Error('too big')
    if (data.length < at + 1 + size) return data
    use(data[0], data.subarray(at + 1, at + 1 + size))
    data = data.subarray(at + 1 + size)
  }
}

export function openMqtt({ tls, id, user, password, topic, onReady, onMessage, onClose }: Options) {
  let data: Buffer = Buffer.alloc(0), over = false, beat: NodeJS.Timeout | undefined
  const socket = connect(tls)
  const end = (error?: Error) => { if (over) return; over = true; clearInterval(beat); socket.destroy(); onClose(error) }
  socket.setTimeout(15_000, () => end(new Error('silent')))
  socket.on('secureConnect', () => socket.write(packet(0x10, text('MQTT'), Buffer.from([4, 0xc2, 0, KEEP_ALIVE]), text(id), text(user), text(password))))
  socket.on('data', (part) => {
    if (over) return
    try {
      data = takePackets(Buffer.concat([data, part]), (head, body) => {
        const kind = head >> 4
        if (over) return
        if (kind === 2) {
          if (body[1]) return end(new Refused(`refused ${body[1]}`))
          socket.setTimeout(SILENCE)
          beat = setInterval(() => socket.write(packet(0xc0)), KEEP_ALIVE * 1000)
          socket.write(packet(0x82, Buffer.from([0, 1]), text(topic), Buffer.from([0])))
        } else if (kind === 9) { if (body[2] & 128) end(new Refused('topic refused')); else onReady() }
        else if (kind === 3) onMessage(body.subarray(2 + body.readUInt16BE(0) + (head & 6 ? 2 : 0)).toString())
      })
    } catch (e) { end(e as Error) }
  })
  socket.on('error', end)
  socket.on('close', () => end())
  return { publish: (to: string, message: object) => { if (!over) socket.write(packet(0x30, text(to), Buffer.from(JSON.stringify(message)))) }, close: () => { over = true; clearInterval(beat); socket.destroy() } }
}
