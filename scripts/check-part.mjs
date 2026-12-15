#!/usr/bin/env node
// Checks registry entries in Node, without a browser or dev server.
//
//   node scripts/check-part.mjs <group> [<group> ...]   check src/registry/parts/<group>.js
//   node scripts/check-part.mjs --all                   every part, the original category entries,
//                                                       and the assembled registry (duplicate ids)
//
// For every entry: required fields, id format, icon, kind, privacy, guide shape,
// that bespoke components exist, and that static imports in the part stay small.
// For entries bound with bindSpec: the spec export exists, has the shape its shell
// expects, has a valid option schema, and (text, calc, visual, image, and file
// generators) runs with its default options and its example without throwing.
// Every source file the part reaches (specs, components and the helpers they import,
// workers included) is scanned for invisible or special characters that break or
// disguise code (write them as \u escapes; see scripts/escapes.mjs). With --all, every
// file under src/ and scripts/ is scanned too.
//
// Exit code 1 when anything fails. checkGroups() is also used by src/registry/registry.test.js.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, resolve, relative } from 'node:path'
import { REQUIRED, ID_PATTERN, TOOL_KINDS, PRIVACY, SHELL_NAMES } from '../src/registry/schema.js'
import { OPTION_TYPES, specValues, effectiveValues } from '../src/specs/util.js'
import { findSpecial } from './escapes.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const registryDir = join(root, 'src/registry')
const partsDir = join(registryDir, 'parts')
const RUN_TIMEOUT_MS = 5000
const ALLOWED_STATIC_IMPORTS = new Set(['lucide-react', '../bind.js'])
const SOURCE_FILE = /\.(m?js|jsx)$/i

/** Groups wired into the category files, in category order. */
export function allGroups() {
  const groups = []
  for (const file of readdirSync(registryDir)) {
    if (!file.endsWith('.js')) continue
    const src = readFileSync(join(registryDir, file), 'utf8')
    for (const m of src.matchAll(/from '\.\/parts\/([a-z0-9-]+)\.js'/g)) groups.push(m[1])
  }
  return [...new Set(groups)]
}

const isComponent = icon => typeof icon === 'function' || (icon !== null && typeof icon === 'object' && '$$typeof' in icon)
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

function importPathOf(fn) {
  return String(fn).match(/import\(\s*['"`]([^'"`]+)['"`]\s*\)/)?.[1] || null
}

function resolveSource(fromDir, spec) {
  const base = resolve(fromDir, spec)
  for (const candidate of [base, `${base}.jsx`, `${base}.js`, join(base, 'index.jsx'), join(base, 'index.js')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

function withTimeout(promise, label) {
  let timer
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} took longer than ${RUN_TIMEOUT_MS / 1000} s`)), RUN_TIMEOUT_MS) }),
  ])
}

function checkOptions(list, where, problems, fixed) {
  if (list === undefined) return
  if (!Array.isArray(list)) { problems.push(`${where}: options/inputs must be an array`); return }
  const keys = new Set()
  for (const option of list) {
    const at = `${where} option "${option?.key}"`
    if (!option || typeof option.key !== 'string' || !option.key) { problems.push(`${where}: an option has no key`); continue }
    if (keys.has(option.key)) problems.push(`${at}: duplicate key`)
    keys.add(option.key)
    if (!OPTION_TYPES.includes(option.type)) problems.push(`${at}: type "${option.type}" is not one of ${OPTION_TYPES.join(', ')}`)
    if (typeof option.label === 'function') { /* checked with real values in checkSpec */ } else if (typeof option.label !== 'string' || !option.label.trim()) problems.push(`${at}: needs a label`)
    for (const field of ['help', 'unit', 'placeholder']) {
      if (option[field] !== undefined && typeof option[field] !== 'string' && typeof option[field] !== 'function') problems.push(`${at}: ${field} must be a string or a function of the values`)
    }
    if (option.show !== undefined && typeof option.show !== 'function') problems.push(`${at}: show must be a function`)
    if (option.type === 'select') {
      if (!Array.isArray(option.choices) || !option.choices.length) problems.push(`${at}: select needs choices`)
      else {
        const values = option.choices.map(c => c?.value)
        if (option.choices.some(c => !c || c.label === undefined || c.label === '')) problems.push(`${at}: every choice needs a value and a label`)
        if (new Set(values.map(String)).size !== values.length) problems.push(`${at}: choice values must be unique`)
        if (option.default !== undefined && !values.includes(option.default)) problems.push(`${at}: default ${JSON.stringify(option.default)} is not one of the choices`)
      }
    }
    if (option.type === 'number' || option.type === 'range') {
      const limit = v => typeof v === 'number' || typeof v === 'function'
      if (option.type === 'range' && (!limit(option.min) || !limit(option.max))) problems.push(`${at}: range needs min and max (numbers, or functions of the values)`)
      for (const field of ['min', 'max', 'step']) {
        if (option[field] !== undefined && !limit(option[field])) problems.push(`${at}: ${field} must be a number or a function of the values`)
      }
      if (typeof option.min === 'function' && option.default === undefined) problems.push(`${at}: an option whose min is a function needs a default`)
      if (typeof option.min === 'number' && typeof option.max === 'number' && option.min > option.max) problems.push(`${at}: min is greater than max`)
      if (typeof option.default === 'number' && ((typeof option.min === 'number' && option.default < option.min) || (typeof option.max === 'number' && option.default > option.max))) problems.push(`${at}: default is outside min/max`)
    }
    if (option.type === 'toggle' && option.default !== undefined && typeof option.default !== 'boolean') problems.push(`${at}: toggle default must be true or false`)
  }
  if (fixed !== undefined && !isPlainObject(fixed)) problems.push(`${where}: fixed must be an object`)
}

function checkNotes(notes, where, problems) {
  if (notes === undefined) return
  const ok = typeof notes === 'string' || (Array.isArray(notes) && notes.every(n => typeof n === 'string'))
  if (!ok) problems.push(`${where}: notes must be a string or an array of strings`)
}

function checkTextResult(result, where, problems) {
  if (result === undefined || result === null || typeof result === 'string') return
  if (!isPlainObject(result)) { problems.push(`${where}: run() must return a string or an object`); return }
  if (result.output !== undefined && typeof result.output !== 'string') problems.push(`${where}: output must be a string`)
  checkReport(result, where, problems)
}

function checkReport(result, where, problems) {
  if (result.error !== undefined && result.error !== '' && typeof result.error !== 'string') problems.push(`${where}: error must be a string`)
  if (result.note !== undefined && result.note !== '' && typeof result.note !== 'string') problems.push(`${where}: note must be a string`)
  if (result.stats !== undefined) {
    if (!Array.isArray(result.stats)) problems.push(`${where}: stats must be an array`)
    else if (result.stats.some(s => !s || typeof s.label !== 'string' || s.value === undefined || s.value === null || typeof s.value === 'object')) problems.push(`${where}: every stat needs a label and a string or number value`)
  }
  if (result.table !== undefined && result.table !== null) {
    const t = result.table
    if (!Array.isArray(t.columns) || !Array.isArray(t.rows)) problems.push(`${where}: table needs columns and rows arrays`)
    else if (t.rows.some(r => !Array.isArray(r) || r.length !== t.columns.length)) problems.push(`${where}: every table row needs ${t.columns.length} cells`)
  }
}

function syntheticImage(width, height) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    const p = i / 4
    data[i] = (p * 7) % 256; data[i + 1] = (p * 13) % 256; data[i + 2] = (p * 29) % 256; data[i + 3] = p % 5 === 0 ? 128 : 255
  }
  return { data, width, height, colorSpace: 'srgb' }
}

async function checkSpec(entry, where, problems, stats) {
  const { shell, module, name } = entry.load.spec
  if (!SHELL_NAMES.includes(shell)) { problems.push(`${where}: unknown shell "${shell}"`); return }
  let mod
  try {
    mod = await module()
  } catch (e) {
    problems.push(`${where}: spec module failed to import in Node (${e.message.split('\n')[0]}). Spec modules must not use the DOM or import React/MUI at load time.`)
    return
  }
  const spec = mod[name]
  if (!spec) { problems.push(`${where}: the spec module has no export "${name}"`); return }
  const options = shell === 'calc' ? spec.inputs : spec.options
  checkOptions(options, where, problems, spec.fixed)
  checkNotes(spec.notes, where, problems)
  const values = specValues(spec)

  // Every show() callback, and every label/help/unit/placeholder given as a function,
  // must work with the starting values.
  for (const option of options || []) {
    if (typeof option.show === 'function') {
      try { option.show({ ...values }) } catch (e) { problems.push(`${where}: show() of "${option.key}" threw: ${e.message}`) }
    }
    for (const field of ['label', 'help', 'unit', 'placeholder']) {
      if (typeof option[field] !== 'function') continue
      try {
        const text = option[field]({ ...values })
        if (typeof text !== 'string' || (field === 'label' && !text.trim())) problems.push(`${where}: ${field}() of "${option.key}" must return ${field === 'label' ? 'a non-empty string' : 'a string'}`)
      } catch (e) { problems.push(`${where}: ${field}() of "${option.key}" threw: ${e.message}`) }
    }
    for (const field of ['min', 'max', 'step']) {
      if (typeof option[field] !== 'function') continue
      try {
        const n = option[field]({ ...values })
        if (typeof n !== 'number' || !Number.isFinite(n)) problems.push(`${where}: ${field}() of "${option.key}" must return a finite number`)
      } catch (e) { problems.push(`${where}: ${field}() of "${option.key}" threw: ${e.message}`) }
    }
  }

  try {
    if (shell === 'text') {
      if (typeof spec.run !== 'function') { problems.push(`${where}: text spec needs run(input, options)`); return }
      if (spec.input !== undefined && spec.input !== false && !isPlainObject(spec.input)) problems.push(`${where}: input must be false or an object`)
      if (spec.output !== undefined && spec.output !== false && !isPlainObject(spec.output)) problems.push(`${where}: output must be false or an object`)
      const sample = spec.input?.sample
      if (sample !== undefined && typeof sample !== 'string') problems.push(`${where}: input.sample must be a string`)
      const sampleOptions = spec.input?.sampleOptions
      if (sampleOptions !== undefined) {
        if (!isPlainObject(sampleOptions)) problems.push(`${where}: input.sampleOptions must be an object`)
        else for (const key of Object.keys(sampleOptions)) if (!(options || []).some(o => o.key === key)) problems.push(`${where}: sampleOptions key "${key}" is not an option`)
      }
      const runs = spec.input === false
        ? [['', values]]
        : [
            ...(spec.runOnEmpty ? [['', values]] : []),
            ['Hello world 123', values],
            ...(sample ? [[sample, sampleOptions ? specValues(spec, sampleOptions) : values]] : []),
          ]
      for (const [input, vals] of runs) {
        const result = await withTimeout(spec.run(input, vals), `run(${JSON.stringify(input.slice(0, 20))})`)
        checkTextResult(result, `${where} run(${JSON.stringify(input.slice(0, 20))})`, problems)
        stats.ran++
      }
    } else if (shell === 'calc') {
      if (!Array.isArray(spec.inputs) || !spec.inputs.length) problems.push(`${where}: calc spec needs inputs`)
      if (typeof spec.compute !== 'function') { problems.push(`${where}: calc spec needs compute(values)`); return }
      const required = spec.required || (spec.inputs || []).filter(i => i.type === 'number' && !i.optional).map(i => i.key)
      for (const key of spec.required || []) if (!(spec.inputs || []).some(i => i.key === key)) problems.push(`${where}: required key "${key}" is not an input`)
      const visibleRequired = required.filter(key => {
        const input = (spec.inputs || []).find(i => i.key === key)
        return input && (!input.show || input.show(values))
      })
      const missing = visibleRequired.some(key => values[key] === '' || values[key] === undefined || Number.isNaN(values[key]))
      if (!missing) {
        const out = spec.compute(values) || {}
        if (!isPlainObject(out)) problems.push(`${where}: compute() must return an object`)
        else {
          checkReport(out, `${where} compute()`, problems)
          if (out.results !== undefined) {
            if (!Array.isArray(out.results)) problems.push(`${where}: results must be an array`)
            else for (const r of out.results) {
              if (!r || typeof r.label !== 'string') problems.push(`${where}: every result needs a label`)
              else if (r.value === undefined || r.value === null || typeof r.value === 'object' || (typeof r.value === 'number' && !Number.isFinite(r.value))) problems.push(`${where}: result "${r.label}" has value ${String(r.value)}; format it as text`)
            }
          }
        }
        stats.ran++
      }
    } else if (shell === 'visual') {
      if (typeof spec.render !== 'function' && !(spec.canvas && typeof spec.canvas.paint === 'function' && typeof spec.canvas.size === 'function')) {
        problems.push(`${where}: visual spec needs render(options) or canvas { size, paint }`); return
      }
      if (spec.randomize !== undefined && typeof spec.randomize !== 'function') problems.push(`${where}: randomize must be a function`)
      if (typeof spec.render === 'function') {
        const out = spec.render(values) || {}
        if (out.svg !== undefined && (typeof out.svg !== 'string' || !/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(out.svg))) problems.push(`${where}: svg must be a complete <svg> string`)
        if (out.code !== undefined && (!Array.isArray(out.code) || out.code.some(c => !c || typeof c.label !== 'string' || typeof c.text !== 'string'))) problems.push(`${where}: code must be [{ label, text }]`)
        if (out.previewStyle !== undefined && !isPlainObject(out.previewStyle)) problems.push(`${where}: previewStyle must be an object`)
        stats.ran++
      }
      if (spec.canvas) {
        const size = spec.canvas.size(values)
        if (!size || !(size.width > 0) || !(size.height > 0) || size.width > 16384 || size.height > 16384) problems.push(`${where}: canvas.size() returned ${JSON.stringify(size)}`)
      }
      if (typeof spec.randomize === 'function') {
        const next = spec.randomize({ ...values })
        if (!isPlainObject(next)) problems.push(`${where}: randomize() must return an options object`)
      }
    } else if (shell === 'image') {
      if (typeof spec.apply !== 'function' && typeof spec.transform !== 'function') { problems.push(`${where}: image spec needs apply() or transform()`); return }
      // output fields may be functions of (options, file); check them with a PNG and a JPEG.
      for (const file of [{ name: 'photo.png', type: 'image/png', size: 1000 }, { name: 'photo.jpg', type: 'image/jpeg', size: 1000 }]) {
        const field = key => (typeof spec.output?.[key] === 'function' ? spec.output[key](values, file) : spec.output?.[key])
        const type = field('type')
        if (type !== undefined && !['keep', 'image/png', 'image/jpeg', 'image/webp'].includes(type)) problems.push(`${where}: output.type "${type}" is not supported`)
        const quality = field('quality')
        if (quality !== undefined && !(typeof quality === 'number' && quality > 0 && quality <= 1)) problems.push(`${where}: output.quality must be a number from 0 to 1`)
        const suffix = field('suffix')
        if (suffix !== undefined && typeof suffix !== 'string') problems.push(`${where}: output.suffix must be a string`)
      }
      for (const preview of [false, true]) {
        if (typeof spec.transform === 'function') {
          const plan = spec.transform({ width: 64, height: 48 }, values, { scale: 1, preview })
          if (!plan || !(plan.width > 0) || !(plan.height > 0) || typeof plan.draw !== 'function') problems.push(`${where}: transform() must return { width, height, draw }`)
          else if (plan.width > 16384 || plan.height > 16384) problems.push(`${where}: transform() returned ${plan.width} × ${plan.height}, larger than browsers can draw (16384 px per side)`)
        }
        if (typeof spec.apply === 'function') {
          const img = syntheticImage(16, 12)
          const out = spec.apply(img, values, { scale: 1, preview })
          if (out !== undefined && (!out || !out.data || out.width !== 16 || out.height !== 12)) problems.push(`${where}: apply() must change the image in place or return a same-sized image`)
        }
      }
      stats.ran++
    } else if (shell === 'file') {
      const generator = spec.files === false
      if (spec.files !== undefined && spec.files !== false) problems.push(`${where}: files must be false (generator) or left out`)
      if (typeof spec.run !== 'function') { problems.push(`${where}: file spec needs run(files, options, { progress, signal })`); return }
      if (!generator && (typeof spec.accept !== 'string' || !spec.accept)) problems.push(`${where}: file spec needs accept (e.g. '.pdf,application/pdf')`)
      if (spec.maxFiles !== undefined && !(Number.isInteger(spec.maxFiles) && spec.maxFiles >= (spec.minFiles || 1))) problems.push(`${where}: maxFiles must be a whole number no smaller than minFiles`)
      if (spec.minFiles !== undefined && !(Number.isInteger(spec.minFiles) && spec.minFiles >= 1)) problems.push(`${where}: minFiles must be a whole number of at least 1`)
      for (const flag of ['multiple', 'ordered', 'auto', 'monospace', 'previews']) {
        if (spec[flag] !== undefined && typeof spec[flag] !== 'boolean') problems.push(`${where}: ${flag} must be true or false`)
      }
      const vals = effectiveValues(spec.options, values, spec.fixed)
      if (generator) {
        // Generators need no files, so they can run here like the other shells.
        const progress = () => {}
        const out = await withTimeout(spec.run([], vals, { progress, signal: new AbortController().signal }), 'run([])')
        if (!isPlainObject(out)) problems.push(`${where}: run() must resolve to an object`)
        else {
          checkReport(out, `${where} run([])`, problems)
          if (out.outputs !== undefined && (!Array.isArray(out.outputs) || out.outputs.some(o => !o || typeof o.name !== 'string' || !o.name || o.data === undefined || o.data === null))) problems.push(`${where}: outputs must be [{ name, data, type? }]`)
        }
        stats.ran++
      }
      // Tools that read files are run by the group's own tests.
    }
  } catch (e) {
    problems.push(`${where}: threw with its default options: ${e?.message || e}`)
  }
}

/** Reports the first special character in a file (see scripts/escapes.mjs). */
function checkCharacters(file, src, problems) {
  const hit = findSpecial(src)
  if (!hit) return
  const cp = hit.cp.toString(16).toUpperCase().padStart(4, '0')
  const how = /\.jsx$/i.test(file)
    ? `write it as {'\\u${cp}'} in JSX text or \\u${cp} inside a string`
    : `write it as \\u${cp} (node scripts/fix-escapes.mjs ${relative(root, file).replace(/\\/g, '/')})`
  problems.push(`${relative(root, file)}:${hit.line}:${hit.column}: literal U+${cp} in source; ${how}`)
}

/** Relative modules a source file imports: static, dynamic, re-exports and workers. */
function localImports(file, src) {
  const found = new Set()
  const patterns = [
    /\bimport\s+(?:[^'"`;]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/g,
    /\bexport\s+[^'"`;]*?\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g,
    /\bimport\(\s*['"`](\.{1,2}\/[^'"`]+)['"`]\s*\)/g,
    /new\s+URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g,
  ]
  for (const pattern of patterns) for (const m of src.matchAll(pattern)) found.add(m[1].split('?')[0])
  return [...found].map(spec => resolveSource(dirname(file), spec)).filter(Boolean)
}

/** Scans a file and every local module it reaches. */
function scanSource(file, where, problems, seen) {
  if (!file || seen.has(file)) return
  seen.add(file)
  if (!SOURCE_FILE.test(file)) return
  const src = readFileSync(file, 'utf8')
  checkCharacters(file, src, problems)
  if (/\/specs\//.test(file.replace(/\\/g, '/')) && /from\s+['"](react|react-dom|@mui\/[^'"]+|lucide-react)['"]/.test(src)) {
    problems.push(`${relative(root, file)}: spec modules must not import React, MUI or lucide (${where})`)
  }
  for (const next of localImports(file, src)) scanSource(next, where, problems, seen)
}

/** With --all: every source file under src/ and scripts/, including ones no entry reaches. */
export function scanTree(problems, seen = new Set()) {
  let count = 0
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (SOURCE_FILE.test(name)) {
        count++
        if (seen.has(path)) continue
        seen.add(path)
        checkCharacters(path, readFileSync(path, 'utf8'), problems)
      }
    }
  }
  walk(join(root, 'src'))
  walk(join(root, 'scripts'))
  return count
}

async function checkEntries(entries, { label, fromDir, requireKind }, problems, stats, seenFiles) {
  if (!Array.isArray(entries)) { problems.push(`${label}: default export must be an array`); return }
  const ids = new Set()
  const names = new Set()
  for (const entry of entries) {
    const id = entry?.id
    const where = `${label}/${id || entry?.name || '?'}`
    if (!isPlainObject(entry)) { problems.push(`${label}: every entry must be an object`); continue }
    for (const field of REQUIRED) if (!entry[field]) problems.push(`${where}: missing "${field}"`)
    if (id && !ID_PATTERN.test(id)) problems.push(`${where}: id must be lowercase words joined by hyphens`)
    if (id && ids.has(id)) problems.push(`${where}: duplicate id in this file`)
    ids.add(id)
    if (entry.name && names.has(entry.name)) problems.push(`${where}: another entry here is also named "${entry.name}"`)
    names.add(entry.name)
    if (entry.name && (typeof entry.name !== 'string' || entry.name.length > 60)) problems.push(`${where}: name must be a short string (60 characters or fewer)`)
    if (entry.desc && (typeof entry.desc !== 'string' || entry.desc.length > 140)) problems.push(`${where}: desc must be one short line (140 characters or fewer)`)
    if (entry.icon && !isComponent(entry.icon)) problems.push(`${where}: icon is not a component (check the lucide-react export name)`)
    if (entry.icon === undefined) problems.push(`${where}: icon is undefined (check the lucide-react export name)`)
    if (entry.load && typeof entry.load !== 'function') problems.push(`${where}: load must be a function`)
    if (requireKind && !entry.kind) problems.push(`${where}: missing "kind"`)
    if (entry.kind !== undefined && !TOOL_KINDS.includes(entry.kind)) problems.push(`${where}: kind "${entry.kind}" is not one of ${TOOL_KINDS.join(', ')}`)
    if (entry.privacy !== undefined && !PRIVACY.includes(entry.privacy)) problems.push(`${where}: privacy must be 'local' or 'network'`)
    if (entry.keywords !== undefined && (!Array.isArray(entry.keywords) || entry.keywords.some(k => typeof k !== 'string'))) problems.push(`${where}: keywords must be an array of strings`)
    if (entry.color !== undefined && !/^#[0-9a-f]{6}$/i.test(entry.color)) problems.push(`${where}: color must be a #rrggbb string`)
    if (entry.props !== undefined && !isPlainObject(entry.props)) problems.push(`${where}: props must be an object`)
    if (entry.guide !== undefined) {
      const g = entry.guide
      const ok = isPlainObject(g) && Array.isArray(g.steps) && g.steps.length > 0 && g.steps.every(s => typeof s === 'string') &&
        Array.isArray(g.features) && g.features.length > 0 && g.features.every(s => typeof s === 'string')
      if (!ok) problems.push(`${where}: guide must be { steps: string[], features: string[] }`)
    }
    if (typeof entry.load !== 'function') continue
    if (entry.load.spec) {
      stats.specs++
      const specPath = importPathOf(entry.load.spec.module)
      scanSource(specPath && resolveSource(fromDir, specPath), where, problems, seenFiles)
      await checkSpec(entry, where, problems, stats)
    } else {
      stats.bespoke++
      const path = importPathOf(entry.load)
      if (!path) { problems.push(`${where}: load() should be () => import('…') of a component file`); continue }
      const file = resolveSource(fromDir, path)
      if (!file) problems.push(`${where}: ${path} does not exist`)
      else scanSource(file, where, problems, seenFiles)
    }
  }
}

function checkStaticImports(file, label, problems) {
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) {
    const from = m[1]
    if (ALLOWED_STATIC_IMPORTS.has(from)) continue
    if (from.startsWith(`./${label}-`) && from.endsWith('.js')) continue
    problems.push(`${label}: static import of "${from}" puts it in the main bundle; import it lazily inside load() (allowed: lucide-react, ../bind.js, ./${label}-*.js)`)
  }
  checkCharacters(file, src, problems)
}

/** Checks the given groups. Returns { problems, stats }. */
export async function checkGroups(groups, { includeOriginal = false, tree = false } = {}) {
  const problems = []
  const stats = { entries: 0, specs: 0, bespoke: 0, ran: 0, scanned: 0 }
  const seenFiles = new Set()
  for (const group of groups) {
    const file = join(partsDir, `${group}.js`)
    if (!existsSync(file)) { problems.push(`${group}: ${relative(root, file)} does not exist`); continue }
    checkStaticImports(file, group, problems)
    let entries
    try {
      entries = (await import(pathToFileURL(file).href)).default
    } catch (e) {
      problems.push(`${group}: the part file failed to import in Node: ${e.message.split('\n')[0]}`)
      continue
    }
    stats.entries += Array.isArray(entries) ? entries.length : 0
    await checkEntries(entries, { label: group, fromDir: partsDir, requireKind: true }, problems, stats, seenFiles)
  }
  if (includeOriginal) {
    for (const category of ['image', 'pdf']) {
      const mod = await import(pathToFileURL(join(registryDir, `${category}.js`)).href)
      const partIds = new Set()
      for (const g of allGroups().filter(g => g.startsWith(`${category}-`))) {
        for (const e of (await import(pathToFileURL(join(partsDir, `${g}.js`)).href)).default) partIds.add(e)
      }
      const original = mod.default.filter(e => !partIds.has(e))
      stats.entries += original.length
      await checkEntries(original, { label: category, fromDir: registryDir, requireKind: false }, problems, stats, seenFiles)
    }
  }
  if (tree) stats.scanned = scanTree(problems, seenFiles)
  return { problems, stats }
}

/** Imports the assembled registry: throws on duplicate ids or missing fields across categories. */
export async function checkRegistry() {
  const problems = []
  try {
    const reg = await import(pathToFileURL(join(registryDir, 'index.js')).href)
    const names = new Map()
    for (const tool of reg.allTools) {
      const key = tool.name.toLowerCase()
      if (names.has(key)) problems.push(`registry: "${tool.name}" is the name of both ${names.get(key)} and ${tool.id}`)
      else names.set(key, tool.id)
    }
    return { problems, count: reg.allTools.length }
  } catch (e) {
    problems.push(`registry: ${e.message.split('\n')[0]}`)
    return { problems, count: 0 }
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = process.argv.slice(2)
  const all = args.includes('--all')
  const groups = all ? allGroups() : args.filter(a => !a.startsWith('--'))
  if (!groups.length) {
    console.log('Usage: node scripts/check-part.mjs <group> [<group> ...] | --all')
    console.log(`Groups: ${allGroups().join(', ')}`)
    process.exit(2)
  }
  const { problems, stats } = await checkGroups(groups, { includeOriginal: all, tree: all })
  if (all) {
    const reg = await checkRegistry()
    problems.push(...reg.problems)
    if (!reg.problems.length) console.log(`Registry assembles: ${reg.count} tools`)
  }
  console.log(`Checked ${stats.entries} entries in ${groups.length} group(s): ${stats.specs} spec-bound, ${stats.bespoke} bespoke, ${stats.ran} spec runs.${all ? ` Scanned ${stats.scanned} source files for special characters.` : ''}`)
  if (problems.length) {
    console.log(`\n${problems.length} problem(s):`)
    for (const p of problems) console.log(`  - ${p}`)
    process.exit(1)
  }
  console.log('No problems found.')
}
