import React, { useState, useMemo, useRef } from 'react'
import {
  Box, Container, Typography, Tabs, Tab, Card, CardActionArea,
  Grid, Avatar, Paper, Button
} from '@mui/material'
import ArrowForwardIcon from '@mui/icons-material/ArrowForward'
import SearchIcon from '@mui/icons-material/Search'
import SecurityIcon from '@mui/icons-material/Security'
import LockIcon from '@mui/icons-material/Lock'
import DevicesIcon from '@mui/icons-material/Devices'
import BoltIcon from '@mui/icons-material/Bolt'
import MoneyOffIcon from '@mui/icons-material/MoneyOff'
import CloudOffIcon from '@mui/icons-material/CloudOff'
import TouchAppIcon from '@mui/icons-material/TouchApp'
import FileDownloadIcon from '@mui/icons-material/FileDownload'
import { InputBase } from '@mui/material'
import { categories, allTools, searchTools } from '../registry'
import AdBanner from './AdBanner'

// On the "All Tools" tab each category shows its first tools and a link to the rest.
const PREVIEW_COUNT = 10

const TABS = [
  { id: 'all', label: 'All Tools' },
  ...categories.map(c => ({ id: c.id, label: c.short })),
]

function ToolCard({ tool, onSelect, index }) {
  const color = tool.color
  return (
    <Card
      elevation={0}
      sx={{
        borderRadius: 3,
        border: '1px solid',
        borderColor: 'grey.200',
        transition: 'all 0.25s cubic-bezier(.4,0,.2,1)',
        animation: 'fadeIn 0.35s ease-out backwards',
        animationDelay: `${Math.min(index, 12) * 30}ms`,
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
  const [query, setQuery] = useState('')
  const matches = useMemo(() => searchTools(query, 200), [query])
  const searching = query.trim().length > 0
  const visibleCategories = activeTab === 'all' ? categories : categories.filter(c => c.id === activeTab)
  const toolCount = allTools.length
  const tabsRef = useRef(null)

  const openCategory = (id) => {
    setActiveTab(id)
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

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
            <Box component="span" sx={{ color: '#e5322d' }}>files, text & data</Box> in one place
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 560, mx: 'auto', lineHeight: 1.7 }}>
            {toolCount} tools for images, PDFs, video, text, data, code and everyday tasks. All are{' '}
            <strong>100% FREE</strong> and easy to use — and they all run in your browser.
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
              { icon: <SecurityIcon sx={{ fontSize: 16, color: '#1d4ed8' }} />, label: 'Private by design', bg: '#eff6ff', border: '#bfdbfe', color: '#1d4ed8' },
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

      {/* Search */}
      <Box sx={{ bgcolor: '#fff', display: 'flex', justifyContent: 'center', px: 2, pb: 2 }}>
        <Paper
          elevation={0}
          sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', maxWidth: 560, px: 2, py: 1, borderRadius: 50, border: '1px solid #e5e7eb', bgcolor: '#fafafa' }}
        >
          <SearchIcon sx={{ color: '#999' }} />
          <InputBase
            fullWidth
            placeholder={`Search ${toolCount} tools — e.g. merge pdf, word counter, qr code`}
            value={query}
            onChange={e => setQuery(e.target.value)}
            inputProps={{ 'aria-label': 'Search tools' }}
          />
        </Paper>
      </Box>

      {/* Tabs */}
      <Box ref={tabsRef} sx={{ bgcolor: '#fff', display: 'flex', justifyContent: 'center', pb: 1, px: 1, scrollMarginTop: 72, visibility: searching ? 'hidden' : 'visible' }}>
        <Paper
          elevation={0}
          sx={{ bgcolor: '#f5f5f5', borderRadius: 5, p: 0.5, maxWidth: '100%' }}
        >
          <Tabs
            value={activeTab}
            onChange={(_, v) => setActiveTab(v)}
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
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
              <Tab key={tab.id} value={tab.id} label={tab.label} />
            ))}
          </Tabs>
        </Paper>
      </Box>

      {/* Ad unit removed — was in a thin-content zone (AdSense policy) */}

      {/* Tools Grid */}
      <Container maxWidth="lg" sx={{ py: { xs: 4, md: 6 } }}>
        {searching ? (
          <Box>
            <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 2 }}>
              {matches.length ? `${matches.length} tool${matches.length === 1 ? '' : 's'} match “${query.trim()}”` : `No tools match “${query.trim()}”`}
            </Typography>
            <Grid container spacing={2.5}>
              {matches.map((tool, i) => (
                <Grid size={{ xs: 6, sm: 4, md: 3, lg: 2.4 }} key={tool.id}>
                  <ToolCard tool={tool} onSelect={onSelectTool} index={i} />
                </Grid>
              ))}
            </Grid>
          </Box>
        ) : visibleCategories.map((category, index) => (
          <Box key={category.id} sx={{ mb: 6 }}>
            <SectionHeader
              icon={<category.icon size={22} style={{ color: category.color }} />}
              title={category.name}
              subtitle={category.subtitle}
              color={category.color}
            />
            <Grid container spacing={2.5}>
              {(activeTab === 'all' ? category.tools.slice(0, PREVIEW_COUNT) : category.tools).map((tool, i) => (
                <Grid size={{ xs: 6, sm: 4, md: 3, lg: 2.4 }} key={tool.id}>
                  <ToolCard tool={tool} onSelect={onSelectTool} index={i} />
                </Grid>
              ))}
            </Grid>
            {activeTab === 'all' && category.tools.length > PREVIEW_COUNT && (
              <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2.5 }}>
                <Button
                  variant="outlined"
                  endIcon={<ArrowForwardIcon />}
                  onClick={() => openCategory(category.id)}
                  sx={{ textTransform: 'none', fontWeight: 600, borderRadius: 50, px: 3, color: category.color, borderColor: category.color + '66', '&:hover': { borderColor: category.color, bgcolor: category.color + '0d' } }}
                >
                  See all {category.tools.length} {category.name}
                </Button>
              </Box>
            )}

            {activeTab === 'all' && index === 0 && (
              <Box sx={{ mt: 6 }}>
                {/* ── How It Works — publisher content ── */}
                <Box
                  sx={{
                    bgcolor: '#f9fafb', borderRadius: 3, p: { xs: 3, md: 4 },
                    border: '1px solid #eee',
                  }}
                >
                  <Typography variant="h6" fontWeight={700} color="text.primary" sx={{ mb: 2, textAlign: 'center' }}>
                    How Filezard Works
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', mb: 3, maxWidth: 560, mx: 'auto', lineHeight: 1.7 }}>
                    Filezard runs every tool in your browser using JavaScript, so your files are never uploaded to our servers.
                    Pick a tool, add your file or text, and get the result in seconds.
                  </Typography>

                  <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: { xs: 2, md: 4 } }}>
                    {[
                      { icon: <TouchAppIcon sx={{ fontSize: 28, color: '#4a90d9' }} />, title: '1. Choose a Tool', text: `Browse or search ${toolCount} free tools.` },
                      { icon: <CloudOffIcon sx={{ fontSize: 28, color: '#27ae60' }} />, title: '2. Add Your Input', text: 'Drop a file or paste text — it stays on your device.' },
                      { icon: <FileDownloadIcon sx={{ fontSize: 28, color: '#e5322d' }} />, title: '3. Get the Result', text: 'Download or copy it instantly. No sign-up, no limits.' },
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
              </Box>
            )}
          </Box>
        ))}
      </Container>

      {/* Why Choose Filezard */}
      <Box sx={{ bgcolor: '#fff', py: { xs: 5, md: 7 }, borderTop: '1px solid #eee' }}>
        <Container maxWidth="md">
          <Typography variant="h5" component="h2" fontWeight={700} color="text.primary" sx={{ textAlign: 'center', mb: 1 }}>
            Why Choose Filezard?
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', mb: 4, maxWidth: 560, mx: 'auto', lineHeight: 1.7 }}>
            Unlike other online converters, Filezard never touches your files. Here is how we compare to
            traditional cloud-based tools:
          </Typography>

          {/* Comparison Table */}
          <Box sx={{
            borderRadius: 2, overflow: 'hidden', border: '1px solid #e5e7eb', mb: 4,
            '& table': { width: '100%', borderCollapse: 'collapse' },
            '& th, & td': { px: 2, py: 1.5, textAlign: 'left', fontSize: '0.82rem', borderBottom: '1px solid #f0f0f0' },
            '& th': { bgcolor: '#f9fafb', fontWeight: 700, color: '#333' },
            '& td:first-of-type': { fontWeight: 600, color: '#555' },
          }}>
            <table>
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Filezard</th>
                  <th>Cloud-Based Tools</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>File Privacy</td><td style={{ color: '#15803d' }}>Files never leave your device</td><td style={{ color: '#dc2626' }}>Uploaded to remote servers</td></tr>
                <tr><td>Processing Speed</td><td style={{ color: '#15803d' }}>Instant (local)</td><td style={{ color: '#dc2626' }}>Depends on upload/download</td></tr>
                <tr><td>File Size Limits</td><td style={{ color: '#15803d' }}>Limited only by your device</td><td style={{ color: '#dc2626' }}>Often 10–50 MB caps</td></tr>
                <tr><td>Account Required</td><td style={{ color: '#15803d' }}>No</td><td style={{ color: '#dc2626' }}>Usually yes</td></tr>
                <tr><td>Daily Usage Limits</td><td style={{ color: '#15803d' }}>Unlimited</td><td style={{ color: '#dc2626' }}>Free tiers are limited</td></tr>
                <tr><td>Works Offline</td><td style={{ color: '#15803d' }}>Yes (once loaded)</td><td style={{ color: '#dc2626' }}>No</td></tr>
              </tbody>
            </table>
          </Box>

          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', lineHeight: 1.7, maxWidth: 560, mx: 'auto' }}>
            Filezard is built for people who value their privacy and want fast, reliable results without
            jumping through hoops. Every tool works the same way: select your file, adjust settings, and
            download the result — all in seconds, all on your machine.
          </Typography>
        </Container>
      </Box>

      {/* Ad between content sections */}
      <Box sx={{ bgcolor: '#fff', pb: 2 }}>
        <Container maxWidth="md">
          <AdBanner slot="4587321382" format="auto" sx={{ my: 1 }} />
        </Container>
      </Box>

      {/* FAQ Section */}
      <Box sx={{ bgcolor: '#f9fafb', py: { xs: 5, md: 7 }, borderTop: '1px solid #eee' }}>
        <Container maxWidth="md">
          <Typography variant="h5" component="h2" fontWeight={700} color="text.primary" sx={{ textAlign: 'center', mb: 4 }}>
            Frequently Asked Questions
          </Typography>
          {[
            { q: 'Is Filezard really free?', a: `Yes, all ${toolCount} tools are completely free with no limits, no watermarks, and no premium tiers. We sustain the service through unobtrusive advertising.` },
            { q: 'Are my files safe?', a: 'Absolutely. Your files are processed 100% locally in your browser using JavaScript. They are never uploaded to any server — not ours, not anyone else\'s. Your data stays on your device.' },
            { q: 'Do I need to create an account?', a: 'No. Filezard requires no registration, no email, and no personal information. Just open a tool and start working immediately.' },
            { q: 'What file formats are supported?', a: 'Images (JPG, PNG, WebP, GIF, BMP, and AVIF or HEIC where your browser can open them), PDF and Word files, video and audio (MP4, WebM, MOV, WAV, MP3 and more, depending on your browser), text, CSV, JSON, YAML, ZIP archives, fonts and SVG.' },
            { q: 'Does Filezard work on mobile?', a: 'Yes. Filezard is fully responsive and works on smartphones and tablets in any modern web browser, including Safari on iOS and Chrome on Android.' },
            { q: 'Is there a file size limit?', a: 'There is no upload limit, because nothing is uploaded. The real limit is your device\'s memory: most devices handle files of several hundred megabytes, and a few tools state their own limits (for example PDFs up to 400 MB and ZIP files up to 2 GB).' },
          ].map(({ q, a }) => (
            <Box key={q} sx={{ mb: 3 }}>
              <Typography variant="subtitle2" fontWeight={700} color="text.primary" gutterBottom>
                {q}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.7 }}>
                {a}
              </Typography>
            </Box>
          ))}
        </Container>
      </Box>

      {/* Footer */}
      <Box sx={{ textAlign: 'center', py: 5, borderTop: '1px solid #eee', bgcolor: '#fafafa' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, mb: 1.5 }}>
          <LockIcon sx={{ fontSize: 15, color: '#15803d' }} />
          <Typography variant="caption" sx={{ color: '#555', fontWeight: 600, fontSize: '0.78rem' }}>
            All files are processed <strong>100% locally in your browser</strong> — never uploaded to any server.
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'center', gap: 2, flexWrap: 'wrap', mb: 1.5 }}>
          {['No uploads', 'No sign-up', 'Open source', '100% Free', 'Runs in your browser'].map(tag => (
            <Typography key={tag} variant="caption" sx={{ color: '#999', fontSize: '0.7rem' }}>
              ✓ {tag}
            </Typography>
          ))}
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'center', gap: 3, mb: 1.5 }}>
          <Typography
            component="a" href="#about" variant="caption"
            sx={{ color: '#666', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#e5322d' } }}
          >
            About
          </Typography>
          <Typography
            component="a" href="#privacy" variant="caption"
            sx={{ color: '#666', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#e5322d' } }}
          >
            Privacy Policy
          </Typography>
          <Typography
            component="a" href="#terms" variant="caption"
            sx={{ color: '#666', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#e5322d' } }}
          >
            Terms of Service
          </Typography>
        </Box>
        <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.7rem' }}>
          © {new Date().getFullYear()} Filezard — Free Online Image &amp; PDF Tools
        </Typography>
      </Box>
    </Box>
  )
}
