import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Runs Aura's own server inside the dev server, so `npm run dev` is all it takes. */
const api: Plugin = {
  name: 'aura-api',
  configureServer(server) {
    type Api = ((req: IncomingMessage, res: ServerResponse) => void) & { close(): void }
    let handler: Promise<Api> | undefined, soon: NodeJS.Timeout | undefined
    // The browser gets changed code at once, so Aura's server has to as well.
    server.watcher.on('change', (file) => {
      if (!server.environments.ssr.moduleGraph.getModulesByFile(file)?.size) return
      clearTimeout(soon)
      soon = setTimeout(() => { const old = handler; handler = undefined; old?.then((api) => api.close(), () => {}) }, 200)
    })
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/api/')) return next()
      handler ??= server.ssrLoadModule('/server/api.ts').then((m) => m.createApi(process.env))
      handler.then((handle) => handle(req, res), next)
    })
  },
}

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), api],
  build: { chunkSizeWarningLimit: 1200, copyPublicDir: !isSsrBuild },
  // The server is bundled whole, so the Docker image needs no node_modules.
  ssr: { noExternal: true as const },
}))
