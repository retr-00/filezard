// Browser wiring for src/specs/pdf/pdf-convert-lock.js, set up the same way as
// src/utils/qpdf.js: the qpdf engine (about 1.3 MB of WebAssembly) is served from our own
// origin and only downloaded the first time it is used.
import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'
import { makeLocker } from '../../../specs/pdf/pdf-convert-lock.js'

let factory

async function loadModule() {
  if (!factory) {
    factory = import('@neslinesli93/qpdf-wasm')
      .then(mod => {
        const createModule = mod.default ?? mod
        return options => createModule({ ...options, locateFile: () => wasmUrl })
      })
      .catch(e => {
        factory = undefined
        throw e
      })
  }
  return factory
}

export const { lockPdf } = makeLocker(loadModule)
