import { createElement } from 'react'

// Shared tool shells. Most tools are one of these plus a "spec" object that
// holds the tool's options and its pure logic. The contract of each shell is in
// the comment at the top of its file; docs/adding-tools.md has the overview.
export const shells = {
  text: () => import('../tools/shells/TextTool.jsx'),
  calc: () => import('../tools/shells/CalcTool.jsx'),
  image: () => import('../tools/shells/ImageOpTool.jsx'),
  file: () => import('../tools/shells/FileTool.jsx'),
  visual: () => import('../tools/shells/VisualTool.jsx'),
}

/**
 * Builds a lazy loader that renders a shell with one named spec.
 * The loader carries `.spec = { shell, module, name }` so scripts/check-part.mjs
 * can import the spec in Node and check it without a browser.
 * @param {keyof shells} shell
 * @param {() => Promise<object>} specs Dynamic import of the module that exports the spec.
 * @param {string} name Export name of the spec in that module.
 */
export function bindSpec(shell, specs, name) {
  const loadShell = shells[shell]
  if (!loadShell) throw new Error(`Unknown tool shell "${shell}"`)
  const load = () => Promise.all([loadShell(), specs()]).then(([shellModule, specModule]) => {
    const spec = specModule[name]
    if (!spec) throw new Error(`Tool spec "${name}" was not found`)
    const Shell = shellModule.default
    function BoundTool(props) {
      return createElement(Shell, { spec, ...props })
    }
    BoundTool.displayName = `${Shell.name || 'Shell'}(${name})`
    return { default: BoundTool }
  })
  load.spec = { shell, module: specs, name }
  return load
}
