import React from 'react'
import { Box, Container, Typography, Avatar, Grid, Divider } from '@mui/material'
import SecurityIcon from '@mui/icons-material/Security'
import LockIcon from '@mui/icons-material/Lock'
import SpeedIcon from '@mui/icons-material/Speed'
import DevicesIcon from '@mui/icons-material/Devices'
import CodeIcon from '@mui/icons-material/Code'
import PublicIcon from '@mui/icons-material/Public'
import AdBanner from './AdBanner'
import { categories, allTools } from '../registry/index.js'

const toolCount = allTools.length

export default function AboutPage() {
  return (
    <Box sx={{ animation: 'fadeIn 0.35s ease-out' }}>
      {/* Header */}
      <Box sx={{ bgcolor: '#fff', pt: { xs: 5, md: 7 }, pb: { xs: 4, md: 5 }, textAlign: 'center' }}>
        <Container maxWidth="md">
          <Typography variant="h3" component="h1" fontWeight={800} sx={{ fontSize: { xs: '1.75rem', md: '2.5rem' }, mb: 2, color: '#1a1a2e' }}>
            About <Box component="span" sx={{ color: 'primary.main' }}>Filezard</Box>
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 600, mx: 'auto', lineHeight: 1.8 }}>
            Filezard is a free, open-source suite of {toolCount} tools for images, PDFs, video and audio, text,
            data, code and everyday tasks, and they all run entirely in your browser. We built it because we
            believe file processing should be private, fast, and accessible to everyone — without uploading
            your files to a remote server.
          </Typography>
        </Container>
      </Box>

      <Container maxWidth="md" sx={{ py: { xs: 4, md: 6 } }}>
        {/* Mission */}
        <Box sx={{ mb: 5 }}>
          <Typography variant="h5" fontWeight={700} color="text.primary" gutterBottom>
            Our Mission
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ lineHeight: 1.8, mb: 2 }}>
            Every day, millions of people need to resize an image, compress a PDF, or convert a file format.
            Most online tools require you to upload your files to a third-party server — creating privacy risks,
            slow upload times, and file-size limits. Filezard eliminates all of these problems by processing
            every file directly in your web browser using JavaScript.
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ lineHeight: 1.8 }}>
            Our goal is simple: provide the most complete, privacy-respecting file toolkit on the web — completely
            free, with no accounts, no subscriptions, and no hidden limitations.
          </Typography>
        </Box>

        {/* Core Values */}
        <Typography variant="h5" fontWeight={700} color="text.primary" sx={{ mb: 3 }}>
          What Makes Filezard Different
        </Typography>
        <Grid container spacing={3} sx={{ mb: 5 }}>
          {[
            {
              icon: <LockIcon sx={{ color: '#15803d' }} />,
              title: '100% Private',
              text: 'Your files never leave your device. All processing happens locally in the browser — no uploads and no cloud storage. We never see your files.',
              color: '#15803d',
            },
            {
              icon: <SpeedIcon sx={{ color: '#e5322d' }} />,
              title: 'Instant Processing',
              text: 'No waiting for uploads or server-side queues. Files are processed right on your device, usually in a moment.',
              color: '#e5322d',
            },
            {
              icon: <DevicesIcon sx={{ color: '#4a90d9' }} />,
              title: 'Works Everywhere',
              text: 'Filezard runs on any modern browser — desktop or mobile, Windows, Mac, Linux, iOS, or Android. No software to install.',
              color: '#4a90d9',
            },
            {
              icon: <SecurityIcon sx={{ color: '#7c3aed' }} />,
              title: 'No Account Required',
              text: 'Start using any tool immediately. We do not require sign-up, email verification, or any personal information whatsoever.',
              color: '#7c3aed',
            },
            {
              icon: <CodeIcon sx={{ color: '#e67e22' }} />,
              title: 'Open Technology',
              text: 'Built with React and browser features such as the Canvas, Web Crypto, Web Audio and WebCodecs APIs, plus well-tested open-source libraries like pdf-lib, pdf.js and qpdf (compiled to WebAssembly).',
              color: '#e67e22',
            },
            {
              icon: <PublicIcon sx={{ color: '#0e7490' }} />,
              title: 'Completely Free',
              text: `All ${toolCount} tools are free to use with no daily limits, no watermarks on output, and no premium tiers. Supported by unobtrusive advertising.`,
              color: '#0e7490',
            },
          ].map(({ icon, title, text, color }) => (
            <Grid size={{ xs: 12, sm: 6 }} key={title}>
              <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
                <Avatar sx={{ bgcolor: color + '14', width: 44, height: 44, flexShrink: 0 }}>
                  {icon}
                </Avatar>
                <Box>
                  <Typography variant="subtitle1" fontWeight={700} color="text.primary" gutterBottom>
                    {title}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.7 }}>
                    {text}
                  </Typography>
                </Box>
              </Box>
            </Grid>
          ))}
        </Grid>

        <AdBanner slot="4587321382" format="auto" sx={{ my: 3 }} />

        {/* How It Works */}
        <Box sx={{ mb: 5 }}>
          <Typography variant="h5" fontWeight={700} color="text.primary" gutterBottom>
            How It Works
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ lineHeight: 1.8, mb: 2 }}>
            Traditional file-processing websites upload your files to remote servers, process them, and send
            the results back. This introduces privacy concerns, speed bottlenecks, and file-size caps.
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ lineHeight: 1.8, mb: 2 }}>
            Filezard takes a fundamentally different approach. When you select a file, it stays on your device.
            JavaScript code running inside your browser reads the file, performs the requested transformation
            (resizing, compressing, merging, etc.), and produces a new file, without sending your file anywhere.
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ lineHeight: 1.8 }}>
            This means your files are never exposed to the internet. Even if our website went offline, any
            tool you already have open would continue to work. It also means there are no file-size limits
            beyond what your device's memory can handle.
          </Typography>
        </Box>

        {/* Tools Overview */}
        <Box sx={{ mb: 5 }}>
          <Typography variant="h5" fontWeight={700} color="text.primary" gutterBottom>
            Our Tools
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ lineHeight: 1.8, mb: 2 }}>
            Filezard currently offers {toolCount} tools in {categories.length} categories:
          </Typography>

          {categories.map(category => (
            <Box key={category.id} sx={{ mt: 2 }}>
              <Typography variant="subtitle1" fontWeight={700} color="text.primary" sx={{ mb: 0.5 }}>
                {category.name} ({category.tools.length} tools)
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                {category.subtitle}. For example: {category.tools.slice(0, 6).map(tool => tool.name).join(', ')}.
              </Typography>
            </Box>
          ))}
        </Box>

        {/* Contact */}
        <Divider sx={{ my: 4 }} />
        <Box sx={{ textAlign: 'center', py: 2 }}>
          <Typography variant="h6" fontWeight={700} color="text.primary" gutterBottom>
            Questions or Feedback?
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
            We are always looking to improve Filezard. If you have suggestions, bug reports, or feature
            requests, feel free to reach out. We read every message and appreciate your support in making
            Filezard better for everyone.
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
            Filezard includes open-source software. This software is based in part on the work of the
            Independent JPEG Group. See the{' '}
            <a href="/third-party-licenses.txt" target="_blank" rel="noopener">third-party licence notices</a>.
          </Typography>
        </Box>
      </Container>
    </Box>
  )
}
