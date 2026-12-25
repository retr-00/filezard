import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { ThemeProvider, createTheme, CssBaseline } from '@mui/material'
import Navbar from './components/Navbar'
import ToolPanel from './components/ToolPanel'
import HomePage from './components/HomePage'
import AboutPage from './components/AboutPage'
import PrivacyPage from './components/PrivacyPage'
import TermsPage from './components/TermsPage'
import { useLibrary } from './components/Library'
import { getCategory, getTool } from './registry'

const theme = createTheme({
  typography: {
    fontFamily: "'DM Sans Variable', 'Segoe UI', sans-serif",
    button: { textTransform: 'none', fontWeight: 650 },
  },
  palette: {
    primary: { main: '#087e63', dark: '#08634f' },
    text: { primary: '#172439', secondary: '#586679' },
    background: { default: '#f7f9fb' },
    divider: '#e1e7ed',
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { styleOverrides: { outlined: { borderColor: '#dfe6ec' } } },
  },
  shape: { borderRadius: 8 },
})

const PAGES = { about: AboutPage, privacy: PrivacyPage, terms: TermsPage }
const HOME_TITLE = document.title

function readRoute() {
  const hash = window.location.hash.slice(1)
  if (Object.hasOwn(PAGES, hash)) return { page: hash }
  if (hash === '/favorites' || hash === '/recent') return { view: hash.slice(1) }
  if (hash.startsWith('/category/')) {
    const category = getCategory(hash.slice('/category/'.length))
    if (category) return { category }
  }
  // Accept older short links such as #compress.
  const match = hash.match(/^(?:\/tool\/)?([a-z0-9-]+)$/)
  const tool = match && getTool(match[1])
  return tool ? { tool } : { view: 'all' }
}

export default function App() {
  const [route, setRoute] = useState(readRoute)
  const { page, tool, category, view } = route
  const library = useLibrary(tool)
  const [query, setQuery] = useState('')
  const [sortByName, setSortByName] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const main = useRef(null)
  const previousList = useRef(null)

  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Restore a list's search and scroll position on Back, without putting search text in the URL.
  useLayoutEffect(() => {
    const previous = previousList.current
    const returning = previous && previous.hash === window.location.hash
    if (!tool) setQuery(returning ? previous.query : '')
    main.current.focus({ preventScroll: true })
    window.scrollTo(0, returning ? previous.y : 0)
    if (!tool) previousList.current = null
  }, [route, tool])

  useEffect(() => {
    const title = tool?.name || category?.name || (view === 'recent' && 'Recent') ||
      (view === 'favorites' && 'Favorites') || (page && page[0].toUpperCase() + page.slice(1))
    document.title = title ? title + ' | Filezard' : HOME_TITLE
    if (!tool) return
    if (window.location.hash !== '#/tool/' + tool.id) {
      window.history.replaceState(null, '', '#/tool/' + tool.id)
    }
    window.gtag?.('event', 'tool_open', { tool_id: tool.id, tool_name: tool.name })
  }, [tool, page, category, view])

  const selectTool = useCallback((nextTool) => {
    if (!tool && !page) {
      previousList.current = { hash: window.location.hash, query, y: window.scrollY }
    } else {
      previousList.current = null
    }
    window.location.hash = '/tool/' + nextTool.id
  }, [tool, page, query])

  const goBack = () => {
    if (previousList.current) window.history.back()
    else window.location.hash = ''
  }
  function resetSearch() {
    previousList.current = null
    setQuery('')
  }
  const Page = PAGES[page]
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); main.current.focus() }}>Skip to content</a>
      <Navbar searchOpen={searchOpen} setSearchOpen={setSearchOpen} route={route} library={library} onSelectTool={selectTool} resetSearch={resetSearch} />
      <main id="main" ref={main} tabIndex={-1}>
        {Page ? <Page /> : tool ? (
          <ToolPanel key={tool.id} tool={tool} library={library} onBack={goBack} openSearch={() => setSearchOpen(true)} />
        ) : (
          <HomePage category={category} view={view} library={library} onSelectTool={selectTool}
            query={query} setQuery={setQuery} sortByName={sortByName} setSortByName={setSortByName} />
        )}
      </main>
    </ThemeProvider>
  )
}
