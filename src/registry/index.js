// The single list of tools. The sidebar, home page, search, routes and tool
// page are all driven from here.
//
// Each category file exports an array of entries:
//   id        unique, URL-safe; the tool lives at #/tool/<id>. Never rename a shipped id.
//   name      short title, e.g. "Word Counter"
//   desc      one line, shown on cards and under the title
//   icon      a lucide-react icon component
//   load      () => import(...) resolving to a module whose default export is the tool component
//             (use bindSpec() from ./bind.js for tools built on a shared shell)
//   props     optional props passed to the component (presets of one engine)
//   color     optional accent; defaults to the category colour
//   keywords  optional extra search terms
//   kind      'file' (default) | 'image' | 'text' | 'stats' | 'calc' | 'generator' | 'visual' | 'live'
//             — picks the default how-to copy (see schema.js)
//   privacy   'local' (default) | 'network' — 'network' when the tool sends requests off the device
//   guide     optional { steps: string[], features: string[] } for the how-to section
import { CATEGORIES } from './categories.js'
import { REQUIRED, ID_PATTERN } from './schema.js'
import image from './image.js'
import pdf from './pdf.js'
import media from './media.js'
import text from './text.js'
import data from './data.js'
import dev from './dev.js'
import design from './design.js'
import files from './files.js'
import security from './security.js'
import calc from './calc.js'
import utility from './utility.js'
import business from './business.js'
import social from './social.js'

const ENTRIES = { image, pdf, media, text, data, dev, design, files, security, calc, utility, business, social }

const byId = new Map()

export const categories = CATEGORIES.map(category => {
  const tools = (ENTRIES[category.id] || []).map(entry => {
    for (const field of REQUIRED) {
      if (!entry[field]) throw new Error(`Tool "${entry.id || entry.name}" in ${category.id} is missing "${field}"`)
    }
    if (!ID_PATTERN.test(entry.id)) throw new Error(`Tool id "${entry.id}" must be lowercase words joined by hyphens`)
    if (byId.has(entry.id)) throw new Error(`Duplicate tool id "${entry.id}"`)
    const tool = {
      kind: 'file',
      privacy: 'local',
      keywords: [],
      ...entry,
      category: category.id,
      color: entry.color || category.color,
    }
    byId.set(tool.id, tool)
    return tool
  })
  return { ...category, tools }
}).filter(category => category.tools.length > 0)

export const allTools = categories.flatMap(category => category.tools)

// Retired ids that still open a tool, so old links and bookmarks keep working.
const ALIASES = {
  // The old "Remove Background" cut out a fixed ellipse; the real tools key out plain backgrounds.
  removebg: 'remove-white-background',
}

export function getTool(id) {
  return byId.get(id) || byId.get(ALIASES[id]) || null
}

export function getCategory(id) {
  return categories.find(category => category.id === id) || null
}

export function getToolColor(idOrTool) {
  const tool = typeof idOrTool === 'string' ? getTool(idOrTool) : idOrTool
  return tool?.color || '#e5322d'
}

function normalise(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
}

const searchIndex = allTools.map(tool => ({
  tool,
  name: normalise(tool.name),
  words: normalise([tool.desc, ...tool.keywords, getCategory(tool.category)?.short || ''].join(' ')),
}))

/**
 * Ranks tools against a query: name prefix, then name match, then every
 * query word found in the name, description, keywords or category.
 */
export function searchTools(query, limit = 50) {
  const q = normalise(query.trim())
  if (!q) return []
  const terms = q.split(/\s+/)
  const scored = []
  for (const entry of searchIndex) {
    let score = 0
    if (entry.name.startsWith(q)) score = 100
    else if (entry.name.includes(q)) score = 80
    else if (terms.every(t => entry.name.includes(t))) score = 60
    else if (terms.every(t => entry.name.includes(t) || entry.words.includes(t))) score = 40
    if (score) scored.push({ score: score - entry.name.length / 100, tool: entry.tool })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map(s => s.tool)
}
