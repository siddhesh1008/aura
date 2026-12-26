import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Runs Aura's own server inside the dev server, so `npm run dev` is all it takes. */
const api: Plugin = {
  name: 'aura-api',
  configureServer(server) {
    let handler: Promise<(req: IncomingMessage, res: ServerResponse) => void> | undefined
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
