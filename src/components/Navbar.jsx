import React, { useEffect, useState } from 'react'
import {
  AppBar, Toolbar, Typography, Box, Container, IconButton,
  Drawer, List, ListItem, ListItemButton, ListItemIcon, ListItemText,
  Divider, Avatar, Collapse, Button,
} from '@mui/material'
import MenuIcon from '@mui/icons-material/Menu'
import CloseIcon from '@mui/icons-material/Close'
import LockIcon from '@mui/icons-material/Lock'
import SearchIcon from '@mui/icons-material/Search'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { categories } from '../registry'
import ToolSearch, { useSearchShortcut } from './ToolSearch'
import filezardLogo from '../assets/filezard logo.png'

function FilezardLogo({ size = 36 }) {
  return (
    <img
      src={filezardLogo}
      alt="Filezard logo"
      width={size}
      height={size}
      style={{ display: 'block', flexShrink: 0, objectFit: 'contain' }}
    />
  )
}

export default function Navbar({ onHome, onSelectTool, activeTool }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [expanded, setExpanded] = useState(() => new Set(activeTool ? [activeTool.category] : []))
  useSearchShortcut(setSearchOpen)

  // Keep the open tool's category expanded when the menu opens.
  useEffect(() => {
    if (drawerOpen && activeTool) setExpanded(prev => new Set(prev).add(activeTool.category))
  }, [drawerOpen, activeTool])

  const toggleCategory = (id) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleToolClick = (tool) => {
    if (onSelectTool) onSelectTool(tool)
    setDrawerOpen(false)
  }

  return (
    <>
      {/* Top Trust Bar */}
      <Box
        sx={{
          bgcolor: '#15803d',
          color: '#fff',
          py: 0.65,
          px: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: { xs: 2, md: 4 },
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
          <span style={{ fontSize: '0.85rem' }}>🔒</span>
          <Typography component="span" sx={{ fontWeight: 600, fontSize: '0.72rem', color: '#dcfce7', letterSpacing: 0.2 }}>
            Files processed <strong style={{ color: '#fff' }}>100% in your browser</strong>
          </Typography>
        </Box>
        <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 0.6 }}>
          <span style={{ fontSize: '0.85rem' }}>🛡️</span>
          <Typography component="span" sx={{ fontWeight: 600, fontSize: '0.72rem', color: '#dcfce7', letterSpacing: 0.2 }}>
            Never uploaded to any server
          </Typography>
        </Box>
        <Box sx={{ display: { xs: 'none', md: 'flex' }, alignItems: 'center', gap: 0.6 }}>
          <span style={{ fontSize: '0.85rem' }}>✅</span>
          <Typography component="span" sx={{ fontWeight: 600, fontSize: '0.72rem', color: '#dcfce7', letterSpacing: 0.2 }}>
            100% Free · No signup
          </Typography>
        </Box>
        <Box sx={{ display: { xs: 'none', md: 'flex' }, alignItems: 'center', gap: 0.6 }}>
          <span style={{ fontSize: '0.85rem' }}>⚡</span>
          <Typography component="span" sx={{ fontWeight: 600, fontSize: '0.72rem', color: '#dcfce7', letterSpacing: 0.2 }}>
            Instant processing
          </Typography>
        </Box>
      </Box>

      {/* Main Navbar */}
      <AppBar
        position="sticky"
        elevation={0}
        sx={{
          bgcolor: 'rgba(255,255,255,0.97)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid #e5e7eb',
        }}
      >
        <Container maxWidth="lg">
          <Toolbar disableGutters sx={{ height: 60, justifyContent: 'space-between' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <IconButton
                onClick={() => setDrawerOpen(true)}
                sx={{ color: '#555' }}
                aria-label="Open tools menu"
              >
                <MenuIcon />
              </IconButton>
              <Box
                onClick={onHome}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1.5,
                  cursor: 'pointer', '&:hover': { opacity: 0.85 },
                  transition: 'opacity 0.2s',
                }}
              >
                <FilezardLogo size={34} />
                <Typography variant="h6" fontWeight={800} sx={{ color: '#1a1a2e', letterSpacing: -0.5 }}>
                  File<Box component="span" sx={{ color: '#e5322d' }}>zard</Box>
                </Typography>
              </Box>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Button
              onClick={() => setSearchOpen(true)}
              startIcon={<SearchIcon />}
              aria-label="Search tools"
              sx={{
                color: '#555', bgcolor: '#f3f4f6', borderRadius: 50, textTransform: 'none',
                fontWeight: 500, fontSize: '0.82rem', px: { xs: 1.25, sm: 2 }, minWidth: 0,
                '&:hover': { bgcolor: '#e5e7eb' },
                '& .MuiButton-startIcon': { mr: { xs: 0, sm: 0.75 } },
              }}
            >
              <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>Search tools</Box>
              <Box component="span" sx={{ display: { xs: 'none', md: 'inline' }, ml: 1, color: '#999', fontSize: '0.72rem' }}>Ctrl K</Box>
            </Button>

            {/* Safety badge */}
            <Box
              sx={{
                display: { xs: 'none', md: 'flex' },
                alignItems: 'center',
                gap: 0.75,
                bgcolor: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: 50,
                px: 1.5,
                py: 0.5,
              }}
            >
              <LockIcon sx={{ fontSize: 13, color: '#15803d' }} />
              <Typography variant="caption" fontWeight={700} sx={{ color: '#15803d', fontSize: '0.7rem' }}>
                Files stay on your device
              </Typography>
            </Box>
            </Box>
          </Toolbar>
        </Container>
      </AppBar>

      {/* Tools Navigation Drawer */}
      <Drawer
        anchor="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        PaperProps={{
          sx: {
            width: { xs: '85vw', sm: 320 },
            maxWidth: 360,
            bgcolor: '#fafafa',
          }
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1.5, borderBottom: '1px solid #eee' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <FilezardLogo size={28} />
            <Typography variant="subtitle1" fontWeight={700} sx={{ color: '#1a1a2e' }}>
              File<Box component="span" sx={{ color: '#e5322d' }}>zard</Box>
            </Typography>
          </Box>
          <IconButton onClick={() => setDrawerOpen(false)} size="small">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        <Box
          onClick={() => { onHome(); setDrawerOpen(false) }}
          sx={{
            px: 2, py: 1.5, cursor: 'pointer',
            bgcolor: !activeTool ? '#e5322d0a' : 'transparent',
            borderLeft: !activeTool ? '3px solid #e5322d' : '3px solid transparent',
            '&:hover': { bgcolor: '#f0f0f0' },
            transition: 'all 0.15s',
          }}
        >
          <Typography variant="body2" fontWeight={600} color={!activeTool ? '#e5322d' : '#555'}>
            🏠 Home
          </Typography>
        </Box>

        <Divider />

        <Box sx={{ px: 2, py: 1.25 }}>
          <Button
            fullWidth
            onClick={() => { setDrawerOpen(false); setSearchOpen(true) }}
            startIcon={<SearchIcon />}
            sx={{ justifyContent: 'flex-start', color: '#666', bgcolor: '#f0f0f0', textTransform: 'none', borderRadius: 2, '&:hover': { bgcolor: '#e8e8e8' } }}
          >
            Search tools
          </Button>
        </Box>

        {categories.map(category => {
          const open = expanded.has(category.id)
          return (
            <List key={category.id} dense disablePadding>
              <ListItemButton onClick={() => toggleCategory(category.id)} sx={{ px: 2, py: 0.9 }} aria-expanded={open}>
                <ListItemIcon sx={{ minWidth: 30 }}>
                  <category.icon size={16} style={{ color: category.color }} />
                </ListItemIcon>
                <ListItemText
                  primary={category.name}
                  primaryTypographyProps={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: 0.6, color: '#777', textTransform: 'uppercase' }}
                />
                <Typography variant="caption" sx={{ color: '#aaa', mr: 0.5 }}>{category.tools.length}</Typography>
                <ExpandMoreIcon sx={{ fontSize: 18, color: '#aaa', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
              </ListItemButton>
              <Collapse in={open} unmountOnExit>
                {category.tools.map(tool => {
                  const color = tool.color
                  const isActive = activeTool?.id === tool.id
                  return (
                    <ListItem key={tool.id} disablePadding>
                      <ListItemButton
                        onClick={() => handleToolClick(tool)}
                        sx={{
                          py: 0.6, px: 2,
                          borderLeft: isActive ? `3px solid ${color}` : '3px solid transparent',
                          bgcolor: isActive ? `${color}0a` : 'transparent',
                          '&:hover': { bgcolor: `${color}10` },
                          transition: 'all 0.15s',
                        }}
                      >
                        <ListItemIcon sx={{ minWidth: 36 }}>
                          <Avatar sx={{ width: 26, height: 26, bgcolor: `${color}14` }} variant="rounded">
                            <tool.icon size={13} style={{ color }} strokeWidth={2} />
                          </Avatar>
                        </ListItemIcon>
                        <ListItemText
                          primary={tool.name}
                          primaryTypographyProps={{
                            fontSize: '0.82rem',
                            fontWeight: isActive ? 600 : 500,
                            color: isActive ? color : '#444',
                          }}
                        />
                      </ListItemButton>
                    </ListItem>
                  )
                })}
              </Collapse>
              <Divider />
            </List>
          )
        })}

        {/* Drawer Footer */}
        <Box sx={{ p: 2, mt: 'auto', borderTop: '1px solid #eee' }}>
          <Typography variant="caption" color="text.disabled" sx={{ display: 'block', textAlign: 'center', lineHeight: 1.7 }}>
            🔒 Tools run <strong>locally in your browser</strong>.<br />
            Your files are never uploaded to our servers.
          </Typography>
        </Box>
      </Drawer>

      <ToolSearch open={searchOpen} onClose={() => setSearchOpen(false)} onSelectTool={onSelectTool} />
    </>
  )
}
