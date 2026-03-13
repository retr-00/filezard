import React, { useState, useCallback } from 'react'
import { ThemeProvider, createTheme, CssBaseline } from '@mui/material'
import Navbar from './components/Navbar'
import ToolPanel from './components/ToolPanel'
import HomePage from './components/HomePage'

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

export default function App() {
  const [activeTool, setActiveTool] = useState(null)

  const selectTool = useCallback((tool) => {
    setActiveTool(tool)
    window.scrollTo(0, 0)
    // Track which tool was opened
    trackEvent('tool_open', {
      tool_id: tool.id,
      tool_name: tool.name,
    })
  }, [])

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <div className="min-h-screen" style={{ backgroundColor: '#f5f7fa' }}>
        <Navbar onHome={() => setActiveTool(null)} onSelectTool={selectTool} activeTool={activeTool} />
        <main>
          {activeTool ? (
            <ToolPanel tool={activeTool} onBack={() => setActiveTool(null)} />
          ) : (
            <HomePage onSelectTool={selectTool} />
          )}
        </main>
      </div>
    </ThemeProvider>
  )
}
