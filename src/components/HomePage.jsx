import React, { useState, useMemo } from 'react'
import {
  Box, Container, Typography, Tabs, Tab, Card, CardActionArea,
  Grid, Chip, Divider, Avatar, Paper
} from '@mui/material'
import ImageIcon from '@mui/icons-material/Image'
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf'
import SecurityIcon from '@mui/icons-material/Security'
import LockIcon from '@mui/icons-material/Lock'
import DevicesIcon from '@mui/icons-material/Devices'
import BoltIcon from '@mui/icons-material/Bolt'
import MoneyOffIcon from '@mui/icons-material/MoneyOff'
import CloudOffIcon from '@mui/icons-material/CloudOff'
import TouchAppIcon from '@mui/icons-material/TouchApp'
import FileDownloadIcon from '@mui/icons-material/FileDownload'
import { toolCategories, getToolColor } from './Sidebar'
import AdBanner from './AdBanner'

const TABS = [
  { id: 'all', label: 'All Tools', icon: null },
  { id: 'image', label: 'Image Tools', icon: <ImageIcon fontSize="small" /> },
  { id: 'pdf', label: 'PDF Tools', icon: <PictureAsPdfIcon fontSize="small" /> },
]

function ToolCard({ tool, onSelect, index }) {
  const color = getToolColor(tool.id)
  return (
    <Card
      elevation={0}
      sx={{
        borderRadius: 3,
        border: '1px solid',
        borderColor: 'grey.200',
        transition: 'all 0.25s cubic-bezier(.4,0,.2,1)',
        animation: 'fadeIn 0.35s ease-out backwards',
        animationDelay: `${index * 30}ms`,
        '&:hover': {
          transform: 'translateY(-6px)',
          boxShadow: `0 12px 32px -8px ${color}30`,
          borderColor: color,
        },
      }}
    >
      <CardActionArea
        onClick={() => onSelect(tool)}
        sx={{ p: 3, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', height: '100%' }}
      >
        <Avatar
          sx={{
            width: 56, height: 56, mb: 2,
            bgcolor: color + '14',
            transition: 'transform 0.2s',
            '.MuiCardActionArea-root:hover &': { transform: 'scale(1.1)' },
          }}
          variant="rounded"
        >
          <tool.icon size={26} style={{ color }} strokeWidth={1.8} />
        </Avatar>
        <Typography variant="subtitle2" fontWeight={600} color="text.primary" gutterBottom>
          {tool.name}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
          {tool.desc}
        </Typography>
      </CardActionArea>
    </Card>
  )
}

function SectionHeader({ icon, title, subtitle, color }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3, mt: 2 }}>
      <Avatar sx={{ bgcolor: color + '14', width: 44, height: 44 }}>
        {icon}
      </Avatar>
      <Box>
        <Typography variant="h6" fontWeight={700} color="text.primary">
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {subtitle}
        </Typography>
      </Box>
    </Box>
  )
}

export default function HomePage({ onSelectTool }) {
  const [activeTab, setActiveTab] = useState('all')

  const imageTools = toolCategories.find(c => c.id === 'image')?.tools || []
  const pdfTools = toolCategories.find(c => c.id === 'pdf')?.tools || []

  const showImage = activeTab === 'all' || activeTab === 'image'
  const showPdf = activeTab === 'all' || activeTab === 'pdf'

  return (
    <Box sx={{ animation: 'fadeIn 0.35s ease-out' }}>
      {/* Hero Section */}
      <Box sx={{ bgcolor: '#fff', pt: { xs: 6, md: 8 }, pb: { xs: 4, md: 5 }, textAlign: 'center' }}>
        <Container maxWidth="md">
          <Typography
            variant="h3"
            component="h1"
            fontWeight={800}
            sx={{ fontSize: { xs: '1.75rem', sm: '2.25rem', md: '2.75rem' }, mb: 2, color: '#1a1a2e' }}
          >
            Every tool you need to work with
            <br />
            <Box component="span" sx={{ color: '#e5322d' }}>Images & PDFs</Box> in one place
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 560, mx: 'auto', lineHeight: 1.7 }}>
            Every tool you need to use PDFs and images, at your fingertips. All are{' '}
            <strong>100% FREE</strong> and easy to use! Process files with just a few clicks — all in your browser.
          </Typography>

          {/* Trust Badges */}
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: { xs: 1, sm: 1.5 },
              mt: 3,
            }}
          >
            {[
              { icon: <LockIcon sx={{ fontSize: 16, color: '#15803d' }} />, label: 'Files stay in your browser', bg: '#f0fdf4', border: '#bbf7d0', color: '#15803d' },
              { icon: <SecurityIcon sx={{ fontSize: 16, color: '#1d4ed8' }} />, label: '100% Safe & Private', bg: '#eff6ff', border: '#bfdbfe', color: '#1d4ed8' },
              { icon: <MoneyOffIcon sx={{ fontSize: 16, color: '#7c3aed' }} />, label: 'Always Free · No signup', bg: '#f5f3ff', border: '#ddd6fe', color: '#7c3aed' },
              { icon: <BoltIcon sx={{ fontSize: 16, color: '#b45309' }} />, label: 'Instant processing', bg: '#fffbeb', border: '#fde68a', color: '#b45309' },
              { icon: <DevicesIcon sx={{ fontSize: 16, color: '#0e7490' }} />, label: 'Works on any device', bg: '#ecfeff', border: '#a5f3fc', color: '#0e7490' },
            ].map(({ icon, label, bg, border, color }) => (
              <Box
                key={label}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 0.6,
                  bgcolor: bg, border: `1px solid ${border}`,
                  borderRadius: 50, px: 1.5, py: 0.6,
                }}
              >
                {icon}
                <Typography variant="caption" fontWeight={600} sx={{ color, fontSize: '0.72rem' }}>
                  {label}
                </Typography>
              </Box>
            ))}
          </Box>
        </Container>
      </Box>

      {/* Tabs */}
      <Box sx={{ bgcolor: '#fff', display: 'flex', justifyContent: 'center', pb: 1 }}>
        <Paper
          elevation={0}
          sx={{ bgcolor: '#f5f5f5', borderRadius: 5, p: 0.5 }}
        >
          <Tabs
            value={activeTab}
            onChange={(_, v) => setActiveTab(v)}
            TabIndicatorProps={{ style: { display: 'none' } }}
            sx={{
              minHeight: 40,
              '& .MuiTab-root': {
                minHeight: 36,
                borderRadius: 4,
                textTransform: 'none',
                fontWeight: 600,
                fontSize: '0.85rem',
                px: 2.5,
                mx: 0.25,
                color: '#666',
                transition: 'all 0.2s',
              },
              '& .Mui-selected': {
                bgcolor: '#fff',
                color: '#e5322d !important',
                boxShadow: '0 1px 6px rgba(0,0,0,0.08)',
              },
            }}
          >
            {TABS.map(tab => (
              <Tab key={tab.id} value={tab.id} label={tab.label} icon={tab.icon} iconPosition="start" />
            ))}
          </Tabs>
        </Paper>
      </Box>

      {/* Ad unit removed — was in a thin-content zone (AdSense policy) */}

      {/* Tools Grid */}
      <Container maxWidth="lg" sx={{ py: { xs: 4, md: 6 } }}>
        {/* Image Tools Section */}
        {showImage && (
          <Box sx={{ mb: showPdf ? 6 : 0 }}>
            <SectionHeader
              icon={<ImageIcon sx={{ color: '#4a90d9' }} />}
              title="Image Tools"
              subtitle="Resize, compress, convert, and edit your images"
              color="#4a90d9"
            />
            <Grid container spacing={2.5}>
              {imageTools.map((tool, i) => (
                <Grid size={{ xs: 6, sm: 4, md: 3, lg: 2.4 }} key={tool.id}>
                  <ToolCard tool={tool} onSelect={onSelectTool} index={i} />
                </Grid>
              ))}
            </Grid>
          </Box>
        )}

        {showImage && showPdf && (
          <Box sx={{ mb: 4 }}>
            <Divider sx={{ mb: 3 }}>
              <Chip label="PDF Tools Below" size="small" sx={{ color: '#999', fontWeight: 500 }} />
            </Divider>

            {/* ── How It Works — publisher content surrounding the ad ── */}
            <Box
              sx={{
                bgcolor: '#f9fafb', borderRadius: 3, p: { xs: 3, md: 4 },
                border: '1px solid #eee', mb: 3,
              }}
            >
              <Typography variant="h6" fontWeight={700} color="text.primary" sx={{ mb: 2, textAlign: 'center' }}>
                How Filezard Works
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', mb: 3, maxWidth: 560, mx: 'auto', lineHeight: 1.7 }}>
                Filezard processes every file entirely in your browser using JavaScript — nothing is ever uploaded to a server.
                Pick a tool, drop your file in, and download the result in seconds.
              </Typography>

              <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: { xs: 2, md: 4 } }}>
                {[
                  { icon: <TouchAppIcon sx={{ fontSize: 28, color: '#4a90d9' }} />, title: '1. Choose a Tool', text: 'Browse 22 free tools for images and PDFs above.' },
                  { icon: <CloudOffIcon sx={{ fontSize: 28, color: '#27ae60' }} />, title: '2. Add Your File', text: 'Drag & drop or click to upload — files stay on your device.' },
                  { icon: <FileDownloadIcon sx={{ fontSize: 28, color: '#e5322d' }} />, title: '3. Download', text: 'Get your processed file instantly. No sign-up, no limits.' },
                ].map(({ icon, title, text }) => (
                  <Box key={title} sx={{ textAlign: 'center', maxWidth: 180 }}>
                    <Avatar sx={{ width: 52, height: 52, bgcolor: '#fff', border: '1px solid #eee', mx: 'auto', mb: 1 }}>
                      {icon}
                    </Avatar>
                    <Typography variant="subtitle2" fontWeight={700} color="text.primary" gutterBottom>
                      {title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
                      {text}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>

            {/* Ad Banner — now surrounded by publisher content */}
            <AdBanner
              slot="4587321382"
              format="auto"
              sx={{ my: 1 }}
            />
          </Box>
        )}

        {/* PDF Tools Section */}
        {showPdf && (
          <Box>
            <SectionHeader
              icon={<PictureAsPdfIcon sx={{ color: '#e5322d' }} />}
              title="PDF Tools"
              subtitle="Merge, split, compress, and manage your PDF documents"
              color="#e5322d"
            />
            <Grid container spacing={2.5}>
              {pdfTools.map((tool, i) => (
                <Grid size={{ xs: 6, sm: 4, md: 3, lg: 2.4 }} key={tool.id}>
                  <ToolCard tool={tool} onSelect={onSelectTool} index={i} />
                </Grid>
              ))}
            </Grid>
          </Box>
        )}
      </Container>

      {/* Footer */}
      <Box sx={{ textAlign: 'center', py: 5, borderTop: '1px solid #eee', bgcolor: '#fafafa' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, mb: 1.5 }}>
          <LockIcon sx={{ fontSize: 15, color: '#15803d' }} />
          <Typography variant="caption" sx={{ color: '#555', fontWeight: 600, fontSize: '0.78rem' }}>
            All files are processed <strong>100% locally in your browser</strong> — never uploaded to any server.
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'center', gap: 2, flexWrap: 'wrap', mb: 1.5 }}>
          {['No uploads', 'No sign-up', 'No tracking', '100% Free', 'Works offline'].map(tag => (
            <Typography key={tag} variant="caption" sx={{ color: '#999', fontSize: '0.7rem' }}>
              ✓ {tag}
            </Typography>
          ))}
        </Box>
        <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.7rem' }}>
          © {new Date().getFullYear()} Filezard — Free Online Image &amp; PDF Tools
        </Typography>
      </Box>
    </Box>
  )
}
