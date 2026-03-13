import React, { useState } from 'react'
import {
  AppBar, Toolbar, Typography, Box, Container, IconButton,
  Drawer, List, ListItem, ListItemButton, ListItemIcon, ListItemText,
  Divider, Avatar, ListSubheader
} from '@mui/material'
import MenuIcon from '@mui/icons-material/Menu'
import CloseIcon from '@mui/icons-material/Close'
import ImageIcon from '@mui/icons-material/Image'
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf'
import LockIcon from '@mui/icons-material/Lock'
import { toolCategories, getToolColor } from './Sidebar'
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

  const imageTools = toolCategories.find(c => c.id === 'image')?.tools || []
  const pdfTools = toolCategories.find(c => c.id === 'pdf')?.tools || []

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

            {/* Safety badge */}
            <Box
              sx={{
                display: { xs: 'none', sm: 'flex' },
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
                100% safe &amp; private
              </Typography>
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

        {/* Image Tools */}
        <List dense disablePadding>
          <ListSubheader sx={{ bgcolor: 'transparent', lineHeight: '36px', fontWeight: 700, fontSize: '0.7rem', letterSpacing: 1, color: '#999', textTransform: 'uppercase', mt: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <ImageIcon sx={{ fontSize: 16, color: '#4a90d9' }} /> Image Tools
            </Box>
          </ListSubheader>
          {imageTools.map(tool => {
            const color = getToolColor(tool.id)
            const isActive = activeTool?.id === tool.id
            return (
              <ListItem key={tool.id} disablePadding>
                <ListItemButton
                  onClick={() => handleToolClick(tool)}
                  sx={{
                    py: 0.75, px: 2,
                    borderLeft: isActive ? `3px solid ${color}` : '3px solid transparent',
                    bgcolor: isActive ? `${color}0a` : 'transparent',
                    '&:hover': { bgcolor: `${color}10` },
                    transition: 'all 0.15s',
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 36 }}>
                    <Avatar sx={{ width: 28, height: 28, bgcolor: `${color}14` }} variant="rounded">
                      <tool.icon size={14} style={{ color }} strokeWidth={2} />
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
        </List>

        <Divider sx={{ my: 0.5 }} />

        {/* PDF Tools */}
        <List dense disablePadding>
          <ListSubheader sx={{ bgcolor: 'transparent', lineHeight: '36px', fontWeight: 700, fontSize: '0.7rem', letterSpacing: 1, color: '#999', textTransform: 'uppercase', mt: 0.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <PictureAsPdfIcon sx={{ fontSize: 16, color: '#e5322d' }} /> PDF Tools
            </Box>
          </ListSubheader>
          {pdfTools.map(tool => {
            const color = getToolColor(tool.id)
            const isActive = activeTool?.id === tool.id
            return (
              <ListItem key={tool.id} disablePadding>
                <ListItemButton
                  onClick={() => handleToolClick(tool)}
                  sx={{
                    py: 0.75, px: 2,
                    borderLeft: isActive ? `3px solid ${color}` : '3px solid transparent',
                    bgcolor: isActive ? `${color}0a` : 'transparent',
                    '&:hover': { bgcolor: `${color}10` },
                    transition: 'all 0.15s',
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 36 }}>
                    <Avatar sx={{ width: 28, height: 28, bgcolor: `${color}14` }} variant="rounded">
                      <tool.icon size={14} style={{ color }} strokeWidth={2} />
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
        </List>

        {/* Drawer Footer */}
        <Box sx={{ p: 2, mt: 'auto', borderTop: '1px solid #eee' }}>
          <Typography variant="caption" color="text.disabled" sx={{ display: 'block', textAlign: 'center', lineHeight: 1.7 }}>
            🔒 All files are processed <strong>locally in your browser</strong>.<br />
            Nothing is ever uploaded to any server.
          </Typography>
        </Box>
      </Drawer>
    </>
  )
}
