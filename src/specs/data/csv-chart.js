// Chart data from CSV rows, for the CSV chart page (which draws it with
// Chart.js). Rows can be plotted one point per row or grouped by the label
// column with a sum, average, count, minimum or maximum. Long series are
// thinned and long category lists are cut to the largest ones, with a note.
import { toNumber, compareCells } from './csv-clean.js'

export const MAX_POINTS = 2000
export const AGGREGATES = ['none', 'sum', 'avg', 'count', 'min', 'max']

const collatorCompare = (a, b) => compareCells(a, b)

/**
 * header, rows: the CSV. options:
 *   x        label column index
 *   ys       value column indexes (ignored for count)
 *   aggregate none | sum | avg | count | min | max
 *   type     bar | line | pie | doughnut | scatter (pie charts use the first value column)
 *   sort     none | label | value-desc | value-asc
 *   limit    most categories to show (the rest are summed as "Other" for pies)
 * Returns { labels, datasets: [{ label, data }], points (scatter), skipped, note } or { error }.
 */
export function chartData(header, rows, { x = 0, ys = [1], aggregate = 'none', type = 'bar', sort = 'none', limit = 50 } = {}) {
  if (!rows.length) return { error: 'There are no rows to chart.' }
  if (x < 0 || x >= header.length) return { error: 'Choose the column for the labels.' }
  const series = (type === 'pie' || type === 'doughnut') ? ys.slice(0, 1) : ys
  if (aggregate !== 'count' && !series.length) return { error: 'Choose at least one column with numbers.' }
  const notes = []
  let skipped = 0

  if (type === 'scatter') {
    const y = series[0]
    const points = []
    for (const row of rows) {
      const px = toNumber(row[x] ?? '')
      const py = toNumber(row[y] ?? '')
      if (px === null || py === null) skipped++
      else points.push({ x: px, y: py })
    }
    if (!points.length) return { error: `No row has numbers in both “${header[x]}” and “${header[y]}”.` }
    const thinned = thin(points)
    if (thinned.length < points.length) notes.push(`Showing ${thinned.length.toLocaleString('en-US')} of ${points.length.toLocaleString('en-US')} points, evenly spaced.`)
    if (skipped) notes.push(`${skipped.toLocaleString('en-US')} rows without two numbers were left out.`)
    return { labels: [], datasets: [{ label: `${header[y]} by ${header[x]}`, data: thinned }], skipped, note: notes.join(' ') }
  }

  if (aggregate === 'none') {
    const labels = []
    const data = series.map(() => [])
    for (const row of rows) {
      const values = series.map(c => toNumber(row[c] ?? ''))
      if (values.every(v => v === null)) { skipped++; continue }
      labels.push(row[x] ?? '')
      values.forEach((v, k) => data[k].push(v))
    }
    if (!labels.length) return { error: 'The chosen columns have no numbers.' }
    const keep = thinIndexes(labels.length)
    if (keep.length < labels.length) notes.push(`Showing ${keep.length.toLocaleString('en-US')} of ${labels.length.toLocaleString('en-US')} rows, evenly spaced. Group the rows (sum, average…) to include every row.`)
    if (skipped) notes.push(`${skipped.toLocaleString('en-US')} rows without numbers were left out.`)
    let order = keep
    if (sort !== 'none') order = sortIndexes(keep, labels, data[0], sort)
    return {
      labels: order.map(i => labels[i]),
      datasets: series.map((c, k) => ({ label: header[c], data: order.map(i => data[k][i]) })),
      skipped,
      note: notes.join(' '),
    }
  }

  // Grouped by label.
  const groups = new Map()
  for (const row of rows) {
    const label = (row[x] ?? '').trim() || '(empty)'
    let group = groups.get(label)
    if (!group) {
      group = { count: 0, stats: series.map(() => ({ sum: 0, n: 0, min: Infinity, max: -Infinity })) }
      groups.set(label, group)
    }
    group.count++
    series.forEach((c, k) => {
      const v = toNumber(row[c] ?? '')
      if (v === null) return
      const s = group.stats[k]
      s.sum += v
      s.n++
      if (v < s.min) s.min = v
      if (v > s.max) s.max = v
    })
  }
  let labels = [...groups.keys()]
  const valueOf = (group, k) => {
    if (aggregate === 'count') return group.count
    const s = group.stats[k]
    if (!s.n) return null
    if (aggregate === 'sum') return s.sum
    if (aggregate === 'avg') return s.sum / s.n
    return aggregate === 'min' ? s.min : s.max
  }
  const datasetCount = aggregate === 'count' ? 1 : series.length
  let data = Array.from({ length: datasetCount }, (_, k) => labels.map(label => valueOf(groups.get(label), k)))
  let order = labels.map((_, i) => i)
  const effectiveSort = sort === 'none' && labels.length > limit ? 'value-desc' : sort
  if (effectiveSort !== 'none') order = sortIndexes(order, labels, data[0], effectiveSort)
  if (order.length > limit) {
    const kept = order.slice(0, limit)
    const rest = order.slice(limit)
    notes.push(`Showing the ${limit} largest of ${labels.length.toLocaleString('en-US')} groups.`)
    if ((type === 'pie' || type === 'doughnut') && aggregate !== 'avg' && aggregate !== 'min' && aggregate !== 'max') {
      const other = rest.reduce((sum, i) => sum + (data[0][i] ?? 0), 0)
      labels = [...kept.map(i => labels[i]), 'Other']
      data = [[...kept.map(i => data[0][i]), other]]
      notes[notes.length - 1] = `Showing the ${limit} largest of ${groups.size.toLocaleString('en-US')} groups; the rest are combined as “Other”.`
      return { labels, datasets: [{ label: datasetLabel(header, series[0], aggregate), data: data[0] }], skipped, note: notes.join(' ') }
    }
    order = kept
  }
  return {
    labels: order.map(i => labels[i]),
    datasets: Array.from({ length: datasetCount }, (_, k) => ({ label: datasetLabel(header, series[k], aggregate), data: order.map(i => data[k][i]) })),
    skipped,
    note: notes.join(' '),
  }
}

function datasetLabel(header, column, aggregate) {
  if (aggregate === 'count') return 'Number of rows'
  const word = { sum: 'Total', avg: 'Average', min: 'Lowest', max: 'Highest' }[aggregate]
  return `${word} ${header[column]}`
}

function sortIndexes(indexes, labels, values, sort) {
  const order = [...indexes]
  if (sort === 'label') return order.sort((a, b) => collatorCompare(labels[a], labels[b]) || a - b)
  const sign = sort === 'value-asc' ? 1 : -1
  return order.sort((a, b) => {
    const va = values[a]
    const vb = values[b]
    if (va === null || vb === null) return (va === null) - (vb === null)
    return sign * (va - vb) || a - b
  })
}

/** Evenly spaced indexes, at most max of them, always keeping the first and last. */
export function thinIndexes(length, max = MAX_POINTS) {
  if (length <= max) return Array.from({ length }, (_, i) => i)
  const step = (length - 1) / (max - 1)
  return Array.from({ length: max }, (_, k) => Math.round(k * step))
}

function thin(points, max = MAX_POINTS) {
  return thinIndexes(points.length, max).map(i => points[i])
}

/** Columns that hold mostly numbers (for the value pickers). */
export function numericColumns(rows, width, sample = 500) {
  return Array.from({ length: width }, (_, c) => {
    let numbers = 0
    let filled = 0
    for (const row of rows.slice(0, sample)) {
      const cell = (row[c] ?? '').trim()
      if (!cell) continue
      filled++
      if (toNumber(cell) !== null) numbers++
    }
    return filled > 0 && numbers / filled >= 0.8
  })
}
