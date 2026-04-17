import React, { useState, useCallback, useEffect } from 'react'
import { ThemeProvider, createTheme, CssBaseline } from '@mui/material'
import Navbar from './components/Navbar'
import ToolPanel from './components/ToolPanel'
import HomePage from './components/HomePage'
import AboutPage from './components/AboutPage'
import PrivacyPage from './components/PrivacyPage'
import TermsPage from './components/TermsPage'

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

export default function App() {
  const [activeTool, setActiveTool] = useState(null)
  const [page, setPage] = useState(null)

  // Listen for hash changes to support page navigation
  useEffect(() => {
    function onHash() {
      const hash = window.location.hash.replace('#', '')
      if (PAGES[hash]) {
        setPage(hash)
        setActiveTool(null)
        window.scrollTo(0, 0)
      } else if (hash === '' || hash === 'home') {
        setPage(null)
        setActiveTool(null)
      }
    }
    window.addEventListener('hashchange', onHash)
    // Check initial hash
    onHash()
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const selectTool = useCallback((tool) => {
    setActiveTool(tool)
    setPage(null)
    window.location.hash = ''
    window.scrollTo(0, 0)
    trackEvent('tool_open', {
      tool_id: tool.id,
      tool_name: tool.name,
    })
  }, [])

  const goHome = useCallback(() => {
    setActiveTool(null)
    setPage(null)
    window.location.hash = ''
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
            <ToolPanel tool={activeTool} onBack={goHome} />
          ) : (
            <HomePage onSelectTool={selectTool} />
          )}
        </main>
      </div>
    </ThemeProvider>
  )
}
