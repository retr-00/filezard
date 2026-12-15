// Search shared by the reference tools (HTTP status codes, MIME types, HTTP
// headers, git commands, ASCII table). Each dataset module exports `reference`:
//   { title, searchLabel, placeholder, groups?: [{ value, label }], layout: 'list' | 'table',
//     key, primary, secondary?, detail?, columns?, items, note, examples? }
// and items are plain objects with at least the `key` field and `group`.

const fold = text => String(text ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '')

/**
 * Ranks items for a query: an exact key match first, then keys that start with
 * the query, then items whose title has every word, then items with every word anywhere.
 * `fields` are the item fields searched; `exact` maps a query to key values it means
 * exactly (for example "0x41" → "65" in the ASCII table).
 */
export function searchItems(items, query, { key, title, fields, group = '', exact } = {}) {
  const pool = group ? items.filter(item => item.group === group) : items
  const q = fold(query).trim()
  if (!q) return pool
  // exact() sees the query as typed: in the ASCII table "A" and "a" are different characters.
  const exactKeys = new Set([q, ...(exact ? exact(String(query).trim()) : [])].map(fold))
  const terms = q.split(/\s+/)
  const scored = []
  pool.forEach((item, index) => {
    const k = fold(item[key])
    const t = fold(item[title])
    const all = fields.map(f => fold(Array.isArray(item[f]) ? item[f].join(' ') : item[f])).join(' \u0001 ')
    let score = 0
    if (exactKeys.has(k)) score = 100
    else if (k.startsWith(q)) score = 80
    else if (t.startsWith(q)) score = 70
    else if (terms.every(term => t.includes(term))) score = 60
    else if (terms.every(term => all.includes(term))) score = 40
    if (score) scored.push({ score, index, item })
  })
  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  return scored.map(s => s.item)
}
