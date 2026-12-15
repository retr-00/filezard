import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// pdf.js reads two sets of data files when a PDF needs them: CMaps (the character maps that
// Chinese, Japanese and Korean text uses) and the standard font data (for PDFs that name one of
// the standard fonts without embedding it). The site serves them at fixed paths, pdfjs/cmaps/
// and pdfjs/standard_fonts/ under the base URL (pdfjsAssetParams() in src/utils/pdfUtils.js
// passes those paths to pdf.js), straight from node_modules/pdfjs-dist: the build writes every
// file of the two folders, licences included, and the dev server serves the same paths.
// Nothing is copied into the repository.
const PDFJS_DATA_FOLDERS = ['cmaps', 'standard_fonts']
const PDFJS_DATA_TYPES = { '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf' }

/** Served path ('pdfjs/cmaps/78-H.bcmap') -> the file in node_modules. */
function pdfjsDataFiles() {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const files = new Map()
  for (const folder of PDFJS_DATA_FOLDERS) {
    for (const name of readdirSync(join(root, folder)).sort()) {
      const path = join(root, folder, name)
      if (statSync(path).isFile()) files.set(`pdfjs/${folder}/${name}`, path)
    }
  }
  return files
}

function pdfjsData() {
  const files = pdfjsDataFiles()
  let base = '/'
  return {
    name: 'filezard-pdfjs-data',
    configResolved(config) {
      base = config.base || '/'
    },
    // Dev server: only the listed files are served (no other path can be reached), anything else
    // goes on to Vite.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        let path
        try {
          path = decodeURIComponent((req.url || '').split(/[?#]/)[0])
        } catch {
          return next()
        }
        const served = path.startsWith(base) ? path.slice(base.length) : null
        const file = served && files.get(served)
        if (!file) return next()
        res.setHeader('Content-Type', PDFJS_DATA_TYPES[extname(served)] || 'text/plain; charset=utf-8')
        res.end(readFileSync(file))
      })
    },
    // Build: each file is written as it is, at its fixed path in the output folder.
    generateBundle() {
      for (const [fileName, path] of files) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsData()],
  optimizeDeps: {
    // Libraries that tools import lazily. Pre-bundling them when the dev server
    // starts avoids "Outdated Optimize Dep" errors the first time a tool opens.
    include: [
      'marked', 'dompurify', 'diff', 'turndown', 'js-yaml', 'papaparse', 'sql-formatter',
      'qrcode', 'jsqr', 'jsbarcode', 'exifr', 'gifenc', 'gifuct-js', 'cronstrue', 'fast-xml-parser',
      'js-beautify', 'bowser', 'chart.js/auto', 'smol-toml', 'mediabunny', 'highlight.js/lib/core',
      'svgo/browser', 'jszip', 'pdf-lib',
    ],
  },
})
