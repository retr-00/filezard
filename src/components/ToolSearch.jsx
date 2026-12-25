import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog, Box, InputBase, List, ListItemButton, ListItemIcon, ListItemText, Avatar, Typography } from '@mui/material'
import { Search, X } from 'lucide-react'
import { searchTools, getCategory } from '../registry'

// Tool search dialog, opened from the navbar or with Ctrl/Cmd+K.
export default function ToolSearch({ open, onClose, onSelectTool }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef(null)
  const results = useMemo(() => searchTools(query, 30), [query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
    }
  }, [open])

  useEffect(() => { setActive(0) }, [query])

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = (tool) => {
    onClose()
    onSelectTool(tool)
  }

  const onKeyDown = (e) => {
    if (!results.length || e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive(i => Math.min(i + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault()
      choose(results[active])
    }
  }

  return (
    <Dialog
      aria-label="Search tools"
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      slotProps={{ paper: { sx: { borderRadius: 3, position: 'absolute', top: { xs: 16, sm: 72 }, m: { xs: 1, sm: 4 } } } }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.5, borderBottom: '1px solid #eee' }}>
        <Search size={22} color="#647488" />
        <InputBase
          autoFocus
          fullWidth
          placeholder="Search tools — e.g. compress, json, qr code"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          inputProps={{ 'aria-label': 'Search tools' }}
        />
        <button className="icon-action" aria-label="Close search" onClick={onClose}><X size={19} /></button>
      </Box>
      <List ref={listRef} dense sx={{ maxHeight: 420, overflowY: 'auto', py: 0.5 }}>
        {query.trim() && results.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 3 }}>
            No tools match “{query}”.
          </Typography>
        )}
        {!query.trim() && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 3 }}>
            Type to search every tool by name, file type or task.
          </Typography>
        )}
        {results.map((tool, i) => (
          <ListItemButton
            key={tool.id}
            data-index={i}
            selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => choose(tool)}
            sx={{ px: 2, py: 0.75 }}
          >
            <ListItemIcon sx={{ minWidth: 40 }}>
              <Avatar variant="rounded" sx={{ width: 30, height: 30, bgcolor: `${tool.color}14` }}>
                <tool.icon size={15} style={{ color: tool.color }} strokeWidth={2} />
              </Avatar>
            </ListItemIcon>
            <ListItemText
              primary={tool.name}
              secondary={`${getCategory(tool.category)?.short} · ${tool.desc}`}
              primaryTypographyProps={{ fontSize: '0.88rem', fontWeight: 600 }}
              secondaryTypographyProps={{ fontSize: '0.75rem', noWrap: true }}
            />
          </ListItemButton>
        ))}
      </List>
    </Dialog>
  )
}

/** Opens the search dialog on Ctrl/Cmd+K. */
export function useSearchShortcut(openSearch) {
  useEffect(() => {
    const onKey = (e) => {
      // A tool that uses Ctrl/Cmd+K itself (for example the Markdown editor's link shortcut) wins.
      if (e.defaultPrevented) return
      if ((e.ctrlKey || e.metaKey) && e.key?.toLowerCase() === 'k') {
        e.preventDefault()
        openSearch()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openSearch])
}
