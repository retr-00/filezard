import React, { Component, Suspense, lazy, useState } from 'react'
import { Box, Container, Typography, Button, Avatar, Divider, CircularProgress, Alert } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import LockIcon from '@mui/icons-material/Lock'
import PublicIcon from '@mui/icons-material/Public'
import AdBanner from './AdBanner'
import { TOOL_GUIDES } from '../registry/guides'

// One lazy component per tool, created on first open. A failed load is
// dropped from the cache so "Try again" really retries.
const lazyTools = new Map()
function lazyToolFor(tool) {
  if (!lazyTools.has(tool.id)) lazyTools.set(tool.id, lazy(tool.load))
  return lazyTools.get(tool.id)
}

class ToolErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.error(`Tool "${this.props.toolId}" crashed`, error)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    // A lazy chunk that fails to download is a network problem; anything else is a bug in the tool.
    const loadFailed = /dynamically imported module|Failed to fetch|Importing a module script failed|error loading dynamically|ChunkLoadError/i.test(`${error?.name} ${error?.message}`)
    return (
      <Alert
        severity="error"
        variant="outlined"
        action={<Button color="inherit" size="small" onClick={this.props.onRetry}>Try again</Button>}
      >
        {loadFailed
          ? 'This tool could not be loaded. Check your connection, then try again or reload the page.'
          : 'Something went wrong in this tool. Try again, or reload the page. Nothing you added has left your device.'}
      </Alert>
    )
  }
}

function ToolLoading() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, py: 8, color: 'text.secondary' }}>
      <CircularProgress size={20} />
      <Typography variant="body2">Loading tool…</Typography>
    </Box>
  )
}

const DEFAULT_GUIDES = {
  file: {
    intro: 'everything runs in your browser, so your files are never uploaded to any server.',
    steps: [
      'Add your file by dragging it into the area above or clicking to browse.',
      'Adjust the settings to match your needs.',
      'Process the file and download the result instantly.',
    ],
    features: ['100% browser-based', 'No file uploads to servers', 'Instant results', 'Free, no sign-up required'],
  },
  image: {
    intro: 'everything runs in your browser, so your images are never uploaded to any server.',
    steps: [
      'Add one or more images by dragging them into the area above or clicking to browse.',
      'Adjust the settings while you watch the preview.',
      'Download the result. Several images come as one ZIP file.',
    ],
    features: ['100% browser-based', 'No uploads to servers', 'Batch processing', 'Free, no sign-up required'],
  },
  text: {
    intro: 'everything runs in your browser, so your text never leaves your device.',
    steps: [
      'Paste or type your text in the input box, or open a text file.',
      'Choose the options you need.',
      'Copy the result or download it as a file.',
    ],
    features: ['Works offline once loaded', 'Nothing is sent to a server', 'Copy or download the result', 'Free, no sign-up required'],
  },
  stats: {
    intro: 'everything runs in your browser, so your text never leaves your device.',
    steps: [
      'Paste or type your text, or open a text file.',
      'Read the results, which update as you type.',
      'Edit the text and the numbers change straight away.',
    ],
    features: ['Updates as you type', 'Works offline once loaded', 'Nothing is sent to a server', 'Free, no sign-up required'],
  },
  calc: {
    intro: 'the calculation happens in your browser as you type.',
    steps: [
      'Enter your values in the fields above.',
      'Adjust any options.',
      'Read the result, which updates instantly.',
    ],
    features: ['Instant results', 'Works offline once loaded', 'No sign-up required', 'Nothing is stored or sent'],
  },
  generator: {
    intro: 'everything is generated in your browser.',
    steps: [
      'Choose the options you want.',
      'Generate a result and adjust until it looks right.',
      'Copy it or download it.',
    ],
    features: ['Generated on your device', 'Unlimited use', 'No sign-up required', 'Copy or download'],
  },
  visual: {
    intro: 'everything is generated in your browser.',
    steps: [
      'Adjust the settings and watch the preview change.',
      'Fine-tune until it looks right.',
      'Copy the code or download the image.',
    ],
    features: ['Live preview', 'Copy-ready code', 'Generated on your device', 'Free, no sign-up required'],
  },
  live: {
    intro: 'everything runs in your browser.',
    steps: [
      'Open the tool and allow any browser permission it asks for.',
      'Use the controls above.',
      'Save or copy the result when you are done.',
    ],
    features: ['Runs in your browser', 'Nothing is uploaded', 'No sign-up required', 'Free to use'],
  },
}

function guideFor(tool) {
  const fallback = DEFAULT_GUIDES[tool.kind] || DEFAULT_GUIDES.file
  const specific = tool.guide || TOOL_GUIDES[tool.id]
  return { ...fallback, ...specific, intro: fallback.intro }
}

export default function ToolPanel({ tool, onBack }) {
  const [attempt, setAttempt] = useState(0)
  const color = tool.color
  const guide = guideFor(tool)
  const ToolComponent = lazyToolFor(tool)
  const usesNetwork = tool.privacy === 'network'

  const retry = () => {
    lazyTools.delete(tool.id)
    setAttempt(a => a + 1)
  }

  return (
    <Box sx={{ animation: 'fadeIn 0.35s ease-out' }}>
      {/* Colored tool header */}
      <Box sx={{ position: 'relative', py: { xs: 5, md: 7 }, px: 2, textAlign: 'center', bgcolor: color }}>
        <Button
          onClick={onBack}
          startIcon={<ArrowBackIcon />}
          sx={{
            position: 'absolute', top: 16, left: { xs: 16, md: 32 },
            color: 'rgba(255,255,255,0.85)', bgcolor: 'rgba(255,255,255,0.15)',
            textTransform: 'none', fontWeight: 500, fontSize: '0.85rem',
            '&:hover': { bgcolor: 'rgba(255,255,255,0.25)' },
          }}
        >
          All tools
        </Button>

        <Avatar
          variant="rounded"
          sx={{ width: 72, height: 72, bgcolor: 'rgba(255,255,255,0.2)', mx: 'auto', mb: 2.5 }}
        >
          <tool.icon size={36} color="#fff" strokeWidth={1.5} />
        </Avatar>

        <Typography variant="h4" component="h1" fontWeight={700} color="#fff" sx={{ fontSize: { xs: '1.5rem', md: '2rem' }, mb: 1 }}>
          {tool.name}
        </Typography>
        <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.85)', maxWidth: 480, mx: 'auto' }}>
          {tool.desc}
        </Typography>
      </Box>

      {/* Tool Content */}
      <Container maxWidth="md" sx={{ py: { xs: 4, md: 6 } }}>
        <ToolErrorBoundary key={`${tool.id}:${attempt}`} toolId={tool.id} onRetry={retry}>
          <Suspense fallback={<ToolLoading />}>
            <ToolComponent {...tool.props} />
          </Suspense>
        </ToolErrorBoundary>

        {/* ── Publisher content: How-to guide + feature highlights ── */}
        <Divider sx={{ my: { xs: 4, md: 5 } }} />

        <Box sx={{ mb: 4 }}>
          <Typography variant="h6" component="h2" fontWeight={700} color="text.primary" gutterBottom>
            How to use {tool.name}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.7 }}>
            {usesNetwork
              ? `${tool.name} is free to use. It runs in your browser and only contacts the addresses you enter.`
              : `${tool.name} is free to use — ${guide.intro}`}
          </Typography>

          {guide.steps.map((step, i) => (
            <Box key={i} sx={{ display: 'flex', gap: 1.5, mb: 1.5, alignItems: 'flex-start' }}>
              <Avatar
                sx={{
                  width: 26, height: 26, fontSize: '0.8rem', fontWeight: 700,
                  bgcolor: color + '18', color: color, flexShrink: 0, mt: 0.2,
                }}
              >
                {i + 1}
              </Avatar>
              <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.65 }}>
                {step}
              </Typography>
            </Box>
          ))}
        </Box>

        <Box sx={{ mb: 3 }}>
          <Typography variant="subtitle2" fontWeight={700} color="text.primary" gutterBottom>
            Key Features
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {guide.features.map((feat) => (
              <Box
                key={feat}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 0.5,
                  bgcolor: color + '0a', border: `1px solid ${color}20`,
                  borderRadius: 5, px: 1.5, py: 0.5,
                }}
              >
                <CheckCircleOutlineIcon sx={{ fontSize: 14, color }} />
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 500 }}>
                  {feat}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 3, mt: 2 }}>
          {usesNetwork
            ? <PublicIcon sx={{ fontSize: 16, color: '#b45309' }} />
            : <LockIcon sx={{ fontSize: 16, color: '#15803d' }} />}
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.6 }}>
            {usesNetwork ? (
              <><strong>This tool uses the network.</strong> {tool.networkNote || 'It sends requests only to the addresses you enter, directly from your browser. Nothing is sent to Filezard.'}</>
            ) : (
              <><strong>Your files stay private.</strong> Everything is processed locally in your browser. Nothing you add to this tool is uploaded to any server.</>
            )}
          </Typography>
        </Box>

        <AdBanner
          slot="3721291846"
          format="auto"
          sx={{ mt: 2 }}
        />
      </Container>

      {/* Footer */}
      <Box sx={{ textAlign: 'center', py: 4, borderTop: '1px solid #eee', bgcolor: '#fafafa' }}>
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
          © {new Date().getFullYear()} Filezard — Free, private browser tools
        </Typography>
      </Box>
    </Box>
  )
}
