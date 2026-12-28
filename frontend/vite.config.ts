import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The daily editor updates this single Pages file independently of frontend builds.
function followBuildersSnapshot(): Plugin {
  const fileName = 'data/follow_builders.json'
  const path = fileURLToPath(new URL('../docs/' + fileName, import.meta.url))
  return {
    name: 'follow-builders-snapshot',
    configureServer(server) {
      server.middlewares.use('/' + fileName, (_req, res, next) => {
        if (!existsSync(path)) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(readFileSync(path))
      })
    },
    buildStart() {
      if (existsSync(path)) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), followBuildersSnapshot()],
  base: '/',
  build: {
    outDir: '../docs',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          // Split heavy chart library
          if (id.includes('node_modules/recharts')) return 'vendor-recharts'
          // FontAwesome core
          if (id.includes('@fortawesome')) return 'vendor-icons'
          // Animation lib
          if (id.includes('node_modules/framer-motion')) return 'vendor-motion'
        },
      },
    },
  },
})
