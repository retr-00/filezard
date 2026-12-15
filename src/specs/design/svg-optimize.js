// SVG optimizer (TextTool spec): shrinks SVG code with SVGO (svgo/browser):
// removes editor data, comments and hidden elements, shortens path data and
// rounds numbers. Runs on a button press because big files take a moment.
import { optimize } from 'svgo/browser'
import { formatBytes } from '../util.js'
import { MAX_SVG_CHARS, utf8Length } from './svg-tools.js'

/** SVGO settings for a set of options. */
export function svgoConfig(o) {
  const overrides = {}
  if (o.keepIds) overrides.cleanupIds = false
  const plugins = [{ name: 'preset-default', params: { floatPrecision: Number(o.precision), overrides } }]
  if (o.responsive) plugins.push('removeDimensions')
  if (o.removeScripts) plugins.push('removeScripts')
  return {
    multipass: !!o.multipass,
    plugins,
    js2svg: o.pretty ? { pretty: true, indent: 2 } : { pretty: false },
  }
}

/** Optimizes SVG markup: { output, before, after } or { error } in plain words. */
export function optimizeSvg(svg, o) {
  const source = String(svg ?? '').replace(/^\uFEFF/, '')
  if (!source.trim()) return { error: 'Paste SVG code or open an .svg file.' }
  if (source.length > MAX_SVG_CHARS) return { error: `This SVG is too large to optimize here (over ${MAX_SVG_CHARS / 1e6} million characters).` }
  if (!/<svg[\s>/]/i.test(source)) return { error: 'This does not look like SVG: SVG code starts with <svg …>.' }
  try {
    const { data } = optimize(source, svgoConfig(o))
    return { output: data, before: utf8Length(source), after: utf8Length(data) }
  } catch (e) {
    if (e?.name === 'SvgoParserError') {
      return { error: `The SVG is not well-formed XML (line ${e.line}, column ${e.column}): ${e.reason}` }
    }
    return { error: `The SVG could not be optimized: ${e?.message || e}` }
  }
}

const SAMPLE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with a vector editor -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="96" height="96" viewBox="0 0 96 96" version="1.1" inkscape:version="1.3">
  <title>Leaf icon</title>
  <metadata>Exported 2026-01-01</metadata>
  <g id="layer1" inkscape:label="Layer 1" inkscape:groupmode="layer">
    <g transform="translate(0.000000, 0.000000)">
      <rect x="0.000000" y="0.000000" width="96.000000" height="96.000000" rx="20.000000" ry="20.000000" fill="#ECFDF5" stroke="none"/>
      <path d="M 24.000000,72.000000 C 24.000000,44.000000 44.000000,24.000000 72.000000,24.000000 C 72.000000,52.000000 52.000000,72.000000 24.000000,72.000000 Z" fill="#10B981" fill-opacity="1.0"/>
      <path d="M 24.000000,72.000000 L 56.000000,40.000000" stroke="#065F46" stroke-width="4.000000" stroke-linecap="round" fill="none"/>
    </g>
  </g>
</svg>`

export const svgOptimizer = {
  input: { label: 'SVG code', placeholder: 'Paste SVG code or open an .svg file…', accept: '.svg,image/svg+xml', sample: SAMPLE, rows: 10 },
  options: [
    {
      key: 'precision', label: 'Decimal places', type: 'select', default: 3,
      choices: [0, 1, 2, 3, 4, 5].map(n => ({ value: n, label: n === 3 ? '3 (recommended)' : String(n) })),
      help: 'Fewer decimals give smaller files; too few can bend small shapes.',
    },
    { key: 'multipass', label: 'Repeat until nothing more can be saved', type: 'toggle', default: true },
    { key: 'removeScripts', label: 'Remove scripts and event handlers', type: 'toggle', default: true },
    { key: 'keepIds', label: 'Keep IDs (needed if CSS or scripts refer to them)', type: 'toggle', default: false },
    { key: 'responsive', label: 'Remove width and height (scales to its container)', type: 'toggle', default: false },
    { key: 'pretty', label: 'Readable output (indented)', type: 'toggle', default: false },
  ],
  output: { label: 'Optimized SVG', filename: 'optimized.svg', type: 'image/svg+xml' },
  monospace: true,
  live: false,
  actionLabel: 'Optimize SVG',
  run(input, o) {
    const result = optimizeSvg(input, o)
    if (result.error) return { error: result.error }
    const saved = result.before - result.after
    return {
      output: result.output,
      stats: [
        { label: 'Original', value: formatBytes(result.before) },
        { label: 'Optimized', value: formatBytes(result.after) },
        { label: 'Saved', value: saved > 0 ? `${formatBytes(saved)} (${Math.round((saved / result.before) * 100)}%)` : 'Nothing' },
      ],
      note: saved > 0
        ? 'Check the result in the SVG Viewer before replacing your file. <title> text is kept for screen readers.'
        : 'This SVG is already about as small as these settings allow.',
    }
  },
}
