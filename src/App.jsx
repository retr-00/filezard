import React, { useState, useCallback, useEffect } from 'react'
import { ThemeProvider, createTheme, CssBaseline } from '@mui/material'
import Navbar from './components/Navbar'
import ToolPanel from './components/ToolPanel'
import HomePage from './components/HomePage'
import AboutPage from './components/AboutPage'
import PrivacyPage from './components/PrivacyPage'
import TermsPage from './components/TermsPage'
import { getTool } from './registry'

// Fire a GA4 custom event (silently ignored if gtag isn't loaded yet)
function trackEvent(eventName, params = {}) {
  if (typeof window.gtag === 'function') {
    window.gtag('event', eventName, params)
  }
}

const theme = createTheme({
  typography: {
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  palette: {
    background: {
      default: '#f5f7fa',
    },
  },
  shape: {
    borderRadius: 8,
  },
})

const PAGES = { about: AboutPage, privacy: PrivacyPage, terms: TermsPage }

const HOME_TITLE = document.title
const TOOL_ROUTE = /^\/tool\/([a-z0-9-]+)$/
// Older links (search results, the structured data in index.html) use #<id>.
const SHORT_TOOL_ROUTE = /^([a-z0-9-]+)$/

// Routes: #about, #privacy, #terms, #/tool/<id> (and #<id>); anything else is home.
function readRoute() {
  const hash = window.location.hash.replace(/^#/, '')
  if (PAGES[hash]) return { page: hash, tool: null }
  const match = hash.match(TOOL_ROUTE) || hash.match(SHORT_TOOL_ROUTE)
  return { page: null, tool: match ? getTool(match[1]) : null }
}

export default function App() {
  const [route, setRoute] = useState(readRoute)
  const { page, tool: activeTool } = route

  useEffect(() => {
    function onHash() {
      setRoute(previous => {
        const next = readRoute()
        if (next.page !== previous.page || next.tool !== previous.tool) window.scrollTo(0, 0)
        return next
      })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    document.title = activeTool ? `${activeTool.name} — Free & Private | Filezard` : HOME_TITLE
    // Old or short links (#compress, an id that was renamed) show the tool's canonical address.
    if (activeTool && window.location.hash !== `#/tool/${activeTool.id}`) {
      window.history.replaceState(null, '', `#/tool/${activeTool.id}`)
    }
    if (activeTool) {
      trackEvent('tool_open', {
        tool_id: activeTool.id,
        tool_name: activeTool.name,
      })
    }
  }, [activeTool])

  const selectTool = useCallback((tool) => {
    window.location.hash = `/tool/${tool.id}`
  }, [])

  const goHome = useCallback(() => {
    if (window.location.hash) window.location.hash = ''
    setRoute({ page: null, tool: null })
    window.scrollTo(0, 0)
  }, [])

  const PageComponent = page ? PAGES[page] : null

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <div className="min-h-screen" style={{ backgroundColor: '#f5f7fa' }}>
        <Navbar onHome={goHome} onSelectTool={selectTool} activeTool={activeTool} />
        <main>
          {PageComponent ? (
            <PageComponent />
          ) : activeTool ? (
            <ToolPanel key={activeTool.id} tool={activeTool} onBack={goHome} />
          ) : (
            <HomePage onSelectTool={selectTool} />
          )}
        </main>
      </div>
    </ThemeProvider>
  )
}
