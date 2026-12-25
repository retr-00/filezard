import React, { useMemo } from 'react'
import {
  ArrowRight, ChevronDown, Flame, Grid2x2, History, List, Search, SearchX, Star, X,
  ImageDown, Files, LetterText, FileOutput, FileVideo, Maximize2,
} from 'lucide-react'
import { categories, allTools, getTool, searchTools } from '../registry'
import illustration from '../assets/toolkit.svg'
import { FavoriteButton } from './Library'
import AdBanner from './AdBanner'

const highlighted = {
  compress: { icon: ImageDown, desc: 'Reduce image file size while keeping it sharp.' },
  'merge-pdf': { icon: Files, desc: 'Combine multiple PDFs into a single file.' },
  'word-counter': { icon: LetterText, desc: 'Count words, characters and sentences.' },
  'qr-code-generator': { desc: 'Create QR codes for links, text and more.' },
  resize: { icon: Maximize2, desc: 'Change image dimensions by pixels or percentage.' },
  'pdf-to-word': { icon: FileOutput, desc: 'Turn PDFs into editable Word documents.' },
  'trim-video': { icon: FileVideo, desc: 'Cut a video to just the part you need.' },
  'json-formatter': { desc: 'Format, validate and minify JSON data.' },
}
const popular = Object.keys(highlighted).map(getTool)
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'

export function Footer() {
  return (
    <footer className="site-footer">
      <span>© {new Date().getFullYear()} Filezard</span>
      <a href="#about">About</a>
      <a href="#privacy">Privacy</a>
      <a href="#terms">Terms</a>
    </footer>
  )
}

function ToolCard({ tool, onSelectTool, library }) {
  const Icon = highlighted[tool.id]?.icon || tool.icon
  return (
    <article className="tool-card" data-category={tool.category}>
      <a href={'#/tool/' + tool.id} onClick={e => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
        e.preventDefault()
        onSelectTool(tool)
      }}>
        <span className="tool-icon"><Icon size={24} strokeWidth={1.9} /></span>
        <div>
          <h3>{tool.name}</h3>
          <p>{highlighted[tool.id]?.desc || tool.desc}</p>
        </div>
      </a>
      <FavoriteButton tool={tool} library={library} />
    </article>
  )
}

function LayoutSwitch({ library }) {
  return (
    <div className="layout-switch" role="group" aria-label="Tool layout">
      {[['grid', Grid2x2], ['list', List]].map(([name, Icon]) => (
        <button key={name} onClick={() => library.setLayout(name)} aria-pressed={library.layout === name}
          aria-label={name === 'grid' ? 'Grid view' : 'List view'} title={name === 'grid' ? 'Grid view' : 'List view'}>
          <Icon size={18} />
        </button>
      ))}
    </div>
  )
}

function Help() {
  const questions = [
    ['How do I use a tool?', 'Pick a tool, add your file or text and adjust the settings. Most tools show a preview as you work. Copy or download your result when you’re ready. Each tool has its own instructions below the workspace.'],
    ['Is Filezard free?', 'Yes. All ' + allTools.length + ' tools are free, with no account or subscription required. Advertising helps keep the site running.'],
    ['Where are my files processed?', 'Most tools run entirely in your browser. Tools that can send data over the network explain when and where it goes. You decide whether to use those options.'],
    ['Which file types can I open?', 'You can work with images, PDFs, Word documents, video, audio, text, data files and ZIP archives. Each file picker lists supported formats. Some media formats depend on your browser.'],
    ['Can I use Filezard on my phone?', 'Yes. Open the menu to browse categories or use the search field. Large files may need more memory than your phone has available.'],
    ['How can I find a tool again?', 'Select the star on any tool to keep it in Favorites on this browser. Recent shows the last 20 tools you opened in this tab. You can clear it at any time.'],
  ]
  return (
    <section className="help-section">
      <h2>Frequently asked questions</h2>
      {questions.map(([question, answer]) => (
        <details key={question}>
          <summary>{question}<ChevronDown size={18} /></summary>
          <p>{answer}</p>
        </details>
      ))}
    </section>
  )
}

export default function HomePage({ category, view, library, onSelectTool, query, setQuery, sortByName, setSortByName }) {
  const searching = Boolean(query.trim())
  const home = view === 'all'
  const matches = useMemo(() => searchTools(query, allTools.length), [query])
  const favorite = view === 'favorites'
  const history = view === 'recent'
  const collection = category?.tools || (favorite ? library.favorites : library.recent).map(getTool)
  const tools = searching ? matches : home ? popular : sortByName && category
    ? [...collection].sort((a, b) => a.name.localeCompare(b.name)) : collection
  const title = category?.name || (favorite ? 'Favorites' : 'Recent')
  const description = category?.subtitle || (favorite ? 'Tools you’ve starred in this browser.' : 'Your last 20 tools in this tab.')
  const EmptyIcon = searching ? SearchX : favorite ? Star : History

  const cards = items => (
    <div className={'tool-cards ' + (library.layout === 'list' ? 'list-layout' : '')}>
      {items.map(tool => <ToolCard key={tool.id} tool={tool} onSelectTool={onSelectTool} library={library} />)}
    </div>
  )
  function clearSearch() {
    setQuery('')
    document.getElementById('catalog-search')?.focus()
  }
  return (
    <div className="catalog" onKeyDown={e => {
      if (!searching || !e.target.matches('.tool-card a')) return
      const links = [...e.currentTarget.querySelectorAll('.tool-card a')]
      const index = links.indexOf(e.target)
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Escape') {
        e.preventDefault()
        const next = index + (e.key === 'ArrowUp' ? -1 : 1)
        if (next < 0 || e.key === 'Escape') document.getElementById('catalog-search')?.focus()
        else links[next]?.focus()
      }
    }}>
      <div className={home ? 'hero' : 'collection-heading'}>
        {home && <img className="hero-art" src={illustration} alt="" />}
        <div className="intro">
          {home ? (
            <>
              <h1>Your everyday <span>toolkit</span></h1>
              <p>{allTools.length} free tools, right in your browser. No sign-up needed.</p>
            </>
          ) : (
            <>
              <h1>{title}</h1>
              <p>{description}</p>
            </>
          )}
          <form role="search" className="tool-search" onSubmit={e => {
            e.preventDefault()
            if (matches.length) onSelectTool(matches[0])
          }}>
            <Search size={21} />
            <input id="catalog-search" placeholder="Search tools by name or task…" aria-label="Search all tools"
              value={query} autoComplete="off" onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') clearSearch()
                if (e.key === 'ArrowDown' && tools.length) {
                  e.preventDefault()
                  document.querySelector('.tool-card a')?.focus()
                }
              }} />
            {query ? (
              <button type="button" className="icon-action" onClick={clearSearch} aria-label="Clear search"><X size={18} /></button>
            ) : <kbd>{shortcut}</kbd>}
          </form>
        </div>
      </div>
      <section className="catalog-section">
        <div className="section-heading">
          <h2 aria-live="polite">
            {searching ? <>Search results <span>{tools.length}</span></>
              : home ? <><Flame className="flame" size={23} />Popular tools</>
                : <>{tools.length} {tools.length === 1 ? 'tool' : 'tools'}</>}
          </h2>
          {history && !searching && tools.length > 0 && (
            <button className="text-action" onClick={library.clearRecent}>Clear recent</button>
          )}
          {category && !searching && (
            <select aria-label="Sort tools" value={sortByName ? 'name' : 'default'}
              onChange={e => setSortByName(e.target.value === 'name')}>
              <option value="default">Default order</option>
              <option value="name">Name (A–Z)</option>
            </select>
          )}
          {tools.length > 0 && <LayoutSwitch library={library} />}
        </div>
        {tools.length ? cards(tools) : (
          <div className="empty-state">
            <EmptyIcon size={32} />
            <h3>{searching ? 'No tools found' : favorite ? 'No favorites yet' : 'No recent tools'}</h3>
            <p>{searching ? 'Try a file type or a shorter keyword.' : favorite
              ? 'Choose the star on any tool to save it here.' : 'Tools you open in this tab will appear here.'}</p>
            {searching ? <button className="text-action" onClick={clearSearch}>Clear search</button> : <a href="#">Browse all tools</a>}
          </div>
        )}
      </section>
      {home && !searching && (
        <>
          {categories.map(c => (
            <section key={c.id} className="catalog-section category-preview" data-category={c.id}>
              <div className="section-heading">
                <h2><c.icon size={22} />{c.name}</h2>
                <a href={'#/category/' + c.id}>View all {c.tools.length} <ArrowRight size={16} /></a>
              </div>
              {cards(c.tools.filter(t => !highlighted[t.id]).slice(0, 4))}
            </section>
          ))}
          <Help />
          <AdBanner slot="4587321382" />
        </>
      )}
      <Footer />
    </div>
  )
}
