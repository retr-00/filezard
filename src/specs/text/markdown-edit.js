// Text edits behind the Markdown editor's toolbar. Each takes the text and the
// selection [start, end) and returns { text, start, end } with the new
// selection, so the component only has to apply it.

/** Wraps the selection (or a placeholder) in markers: **bold**, _italic_, `code`. */
export function wrapSelection(value, start, end, before, after = before, placeholder = 'text') {
  const selected = value.slice(start, end)
  // Toggle off when the selection is already wrapped.
  if (selected && value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after) {
    return {
      text: value.slice(0, start - before.length) + selected + value.slice(end + after.length),
      start: start - before.length,
      end: end - before.length,
    }
  }
  const inner = selected || placeholder
  return {
    text: value.slice(0, start) + before + inner + after + value.slice(end),
    start: start + before.length,
    end: start + before.length + inner.length,
  }
}

/** Adds a prefix to every line the selection touches; prefix(i) gives the prefix for the i-th line. */
export function prefixLines(value, start, end, prefix) {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  let lineEnd = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end)
  if (lineEnd < 0) lineEnd = value.length
  const lines = value.slice(lineStart, lineEnd).split('\n')
  const changed = lines.map((line, i) => prefix(i) + line).join('\n')
  return { text: value.slice(0, lineStart) + changed + value.slice(lineEnd), start: lineStart, end: lineStart + changed.length }
}

/** Puts a block on its own lines with a blank line around it, replacing the selection. */
export function insertBlock(value, start, end, block, selectInside = null) {
  const before = value.slice(0, start)
  const after = value.slice(end)
  const lead = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const tail = !after ? '\n' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const at = before.length + lead.length
  const [from, to] = selectInside ? [at + selectInside[0], at + selectInside[1]] : [at, at + block.length]
  return { text: before + lead + block + tail + after, start: from, end: to }
}

/** Fences the selected lines as a code block, or inserts an empty one. */
export function codeBlock(value, start, end) {
  const selected = value.slice(start, end)
  const fence = selected.includes('```') ? '~~~' : '```'
  const body = selected || 'code'
  return insertBlock(value, start, end, `${fence}\n${body}\n${fence}`, [fence.length + 1, fence.length + 1 + body.length])
}

export const TABLE_TEMPLATE = '| Column 1 | Column 2 |\n| -------- | -------- |\n| Cell     | Cell     |'

/** A link around the selection; the address is selected so it can be typed over. */
export function insertLink(value, start, end) {
  const label = value.slice(start, end) || 'link text'
  const url = 'https://'
  const text = `${value.slice(0, start)}[${label}](${url})${value.slice(end)}`
  const urlStart = start + label.length + 3
  return { text, start: urlStart, end: urlStart + url.length }
}
