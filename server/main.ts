import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi } from './api'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
const web = fileURLToPath(new URL('../web', import.meta.url))
/** Read once at the start. Only these exact paths are ever served. */
const files = new Map(readdirSync(web, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
  const path = join(f.parentPath, f.name)
  return [path.slice(web.length).split(sep).join('/'), { body: readFileSync(path), type: TYPES[extname(path)] ?? 'application/octet-stream' }]
}))

let api: ReturnType<typeof createApi>
try { api = createApi(process.env) } catch (e) { console.error(`Aura can’t start: ${(e as Error).message}`); process.exit(1) }

const server = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0]
  if (path.startsWith('/api/')) return void api(req, res)
  if (!api.signedIn(req)) return res.writeHead(401, { 'www-authenticate': 'Basic realm="Aura"' }).end('Enter the Aura password.')
  const file = files.get(path === '/' ? '/index.html' : path)
  if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return res.writeHead(404).end('Not found.')
  res.writeHead(200, { 'content-type': file.type, 'x-content-type-options': 'nosniff', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' })
  res.end(file.body)
})
const port = Number(process.env.PORT) || 8099
server.listen(port, () => console.log(`Aura is running on port ${port}.`))
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => { server.close(() => process.exit(0)); server.closeAllConnections() })
