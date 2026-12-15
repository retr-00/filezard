// Rules for registry entries, shared by index.js and scripts/check-part.mjs.
// DOM-free so Node can import it.

export const REQUIRED = ['id', 'name', 'desc', 'icon', 'load']

export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// kind picks the default how-to copy on the tool page (see DEFAULT_GUIDES in ToolPanel.jsx).
//   file       files in, files or a report out
//   image      images in, edited images out (ImageOpTool and image editors)
//   text       text in, text out
//   stats      text in, counts or analysis out (no output text)
//   calc       calculators and converters
//   generator  options in, something generated out (passwords, lorem ipsum, QR codes)
//   visual     live preview with code or image export (CSS generators, graphics)
//   live       interactive pages (timers, recorders, inspectors, editors)
export const TOOL_KINDS = ['file', 'image', 'text', 'stats', 'calc', 'generator', 'visual', 'live']

export const PRIVACY = ['local', 'network']

// Shells a spec can be bound to with bindSpec (see bind.js).
export const SHELL_NAMES = ['text', 'calc', 'image', 'file', 'visual']
