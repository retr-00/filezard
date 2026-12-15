// Collapsible tree view of a JSON value. Children are rendered only for open
// nodes and 100 at a time, so large documents stay responsive.
import React, { useEffect, useRef } from 'react'
import { Box, Button } from '@mui/material'

const PAGE = 100
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

export const pathKey = path => JSON.stringify(path)

function preview(value) {
  if (value === null) return { text: 'null', color: '#6b7280' }
  if (Array.isArray(value)) return { text: `[ ${value.length.toLocaleString('en-US')} item${value.length === 1 ? '' : 's'} ]`, color: '#6b7280' }
  if (typeof value === 'object') {
    const n = Object.keys(value).length
    return { text: `{ ${n.toLocaleString('en-US')} key${n === 1 ? '' : 's'} }`, color: '#6b7280' }
  }
  if (typeof value === 'string') {
    const shown = value.length > 160 ? `${value.slice(0, 159)}…` : value
    return { text: JSON.stringify(shown), color: '#047857' }
  }
  if (typeof value === 'number') return { text: String(value), color: '#1d4ed8' }
  return { text: String(value), color: '#7c3aed' }
}

function TreeNode({ name, value, path, depth, view }) {
  const key = pathKey(path)
  const container = value !== null && typeof value === 'object'
  const open = container && view.isOpen(key, depth)
  const selected = view.selectedKey === key
  const rowRef = useRef(null)
  useEffect(() => {
    if (view.focusKey === key && rowRef.current) rowRef.current.scrollIntoView({ block: 'nearest' })
  }, [view.focusKey, key])
  const shown = preview(value)
  let children = null
  if (open) {
    const limit = view.limits[key] || PAGE
    const keys = Array.isArray(value) ? null : Object.keys(value)
    const total = keys ? keys.length : value.length
    const items = []
    for (let i = 0; i < Math.min(limit, total); i++) {
      const childName = keys ? keys[i] : i
      items.push(<TreeNode key={i} name={childName} value={keys ? value[childName] : value[i]} path={[...path, childName]} depth={depth + 1} view={view} />)
    }
    children = (
      <Box role="group" sx={{ pl: 2.25, borderLeft: '1px dashed #e5e7eb', ml: 0.75 }}>
        {items}
        {total > limit && (
          <Button size="small" onClick={() => view.showMore(key, limit + PAGE)} sx={{ textTransform: 'none', my: 0.25 }}>
            Show {Math.min(PAGE, total - limit).toLocaleString('en-US')} more of {(total - limit).toLocaleString('en-US')}
          </Button>
        )}
      </Box>
    )
  }
  return (
    <Box role="treeitem" aria-expanded={container ? open : undefined} aria-selected={selected}>
      <Box ref={rowRef} sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5, py: 0.15, px: 0.5, borderRadius: 1, bgcolor: selected ? '#e0f2fe' : 'transparent', '&:hover': { bgcolor: selected ? '#e0f2fe' : '#f3f4f6' }, minWidth: 0 }}>
        {container ? (
          <Box component="button" type="button" aria-label={open ? `Collapse ${name}` : `Expand ${name}`} onClick={() => view.toggle(key, depth)}
            sx={{ all: 'unset', cursor: 'pointer', width: 16, textAlign: 'center', color: 'text.secondary', flexShrink: 0, '&:focus-visible': { outline: '2px solid #0e7490' } }}>
            {open ? '▾' : '▸'}
          </Box>
        ) : <Box component="span" sx={{ width: 16, flexShrink: 0 }} />}
        <Box component="button" type="button" onClick={() => view.select(path, value)}
          sx={{ all: 'unset', cursor: 'pointer', display: 'flex', gap: 0.75, minWidth: 0, fontFamily: MONO, fontSize: '0.82rem', '&:focus-visible': { outline: '2px solid #0e7490' } }}>
          <Box component="span" sx={{ color: typeof name === 'number' || !path.length ? '#6b7280' : '#9a3412', fontWeight: 600, flexShrink: 0 }}>
            {!path.length ? '$' : typeof name === 'number' ? name : JSON.stringify(name)}
          </Box>
          <Box component="span" sx={{ color: shown.color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shown.text}</Box>
        </Box>
      </Box>
      {children}
    </Box>
  )
}

/**
 * view: { isOpen(key, depth), toggle(key, depth), select(path, value), showMore(key, n),
 *         selectedKey, focusKey, limits }
 */
export default function JsonTree({ value, view, label = 'JSON tree' }) {
  return (
    <Box role="tree" aria-label={label} sx={{ fontFamily: MONO, fontSize: '0.82rem', lineHeight: 1.6, maxHeight: 560, overflow: 'auto', border: '1px solid #eee', borderRadius: 2, p: 1, bgcolor: '#fff' }}>
      <TreeNode name="$" value={value} path={[]} depth={0} view={view} />
    </Box>
  )
}
