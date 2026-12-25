import React, { Component, Suspense, lazy, useState } from 'react'
import { Box, Typography, Button, CircularProgress, Alert } from '@mui/material'
import { ArrowLeft, ChevronDown, Search, ShieldCheck, Globe, BookOpen } from 'lucide-react'
import { getCategory } from '../registry'
import { FavoriteButton } from './Library'
import { Footer } from './HomePage'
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
          : 'This tool ran into an error. Try again or reload the page.'}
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
    steps: [
      'Add your file by dragging it into the area above or clicking to browse.',
      'Adjust the settings to match your needs.',
      'Process the file and download the result instantly.',
    ],
    features: ['100% browser-based', 'No file uploads to servers', 'Instant results', 'Free, no sign-up required'],
  },
  image: {
    steps: [
      'Add one or more images by dragging them into the area above or clicking to browse.',
      'Adjust the settings while you watch the preview.',
      'Download the result. Several images come as one ZIP file.',
    ],
    features: ['100% browser-based', 'No uploads to servers', 'Batch processing', 'Free, no sign-up required'],
  },
  text: {
    steps: [
      'Paste or type your text in the input box, or open a text file.',
      'Choose the options you need.',
      'Copy the result or download it as a file.',
    ],
    features: ['Works offline once loaded', 'Nothing is sent to a server', 'Copy or download the result', 'Free, no sign-up required'],
  },
  stats: {
    steps: [
      'Paste or type your text, or open a text file.',
      'Read the results, which update as you type.',
      'Edit the text and the numbers change straight away.',
    ],
    features: ['Updates as you type', 'Works offline once loaded', 'Nothing is sent to a server', 'Free, no sign-up required'],
  },
  calc: {
    steps: [
      'Enter your values in the fields above.',
      'Adjust any options.',
      'Read the result, which updates instantly.',
    ],
    features: ['Instant results', 'Works offline once loaded', 'No sign-up required', 'Nothing is stored or sent'],
  },
  generator: {
    steps: [
      'Choose the options you want.',
      'Generate a result and adjust until it looks right.',
      'Copy it or download it.',
    ],
    features: ['Generated on your device', 'Unlimited use', 'No sign-up required', 'Copy or download'],
  },
  visual: {
    steps: [
      'Adjust the settings and watch the preview change.',
      'Fine-tune until it looks right.',
      'Copy the code or download the image.',
    ],
    features: ['Live preview', 'Copy-ready code', 'Generated on your device', 'Free, no sign-up required'],
  },
  live: {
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
  return { ...fallback, ...specific }
}

export default function ToolPanel({ tool, onBack, library, openSearch }) {
  const [attempt, setAttempt] = useState(0)
  const category = getCategory(tool.category)
  const guide = guideFor(tool)
  const ToolComponent = lazyToolFor(tool)
  const usesNetwork = tool.privacy === 'network'

  const retry = () => {
    lazyTools.delete(tool.id)
    setAttempt(a => a + 1)
  }

  return (
    <div className="workspace" data-category={tool.category}>
      <div className="workspace-bar">
        <button onClick={onBack}><ArrowLeft size={17} />Back</button>
        <span>/</span>
        <a href={'#/category/' + category.id}>{category.name}</a>
        <button className="workspace-search" onClick={openSearch}><Search size={17} />Search tools</button>
      </div>
      <div className="tool-heading">
        <span className="tool-icon"><tool.icon size={28} strokeWidth={1.9} /></span>
        <div>
          <h1>{tool.name}</h1>
          <p>{tool.desc}</p>
        </div>
        <FavoriteButton tool={tool} library={library} />
      </div>

      {usesNetwork && (
        <p className="privacy-note network"><Globe size={17} />
          {tool.networkNote || 'This tool sends requests from your browser to the addresses you enter.'}
        </p>
      )}

      <div className="tool-body" data-tool={tool.id}>
        <ToolErrorBoundary key={attempt} toolId={tool.id} onRetry={retry}>
          <Suspense fallback={<ToolLoading />}>
            <ToolComponent {...tool.props} />
          </Suspense>
        </ToolErrorBoundary>
      </div>

      {!usesNetwork && (
        <p className="privacy-note"><ShieldCheck size={17} /> This tool processes your data on this device.</p>
      )}
      <details className="tool-guide">
        <summary><BookOpen size={19} />How to use {tool.name}<ChevronDown size={19} /></summary>
        <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
        <ul>{guide.features.map(feature => <li key={feature}>{feature}</li>)}</ul>
      </details>
      <AdBanner slot="3721291846" />
      <Footer />
    </div>
  )
}
