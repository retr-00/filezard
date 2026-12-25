import React, { useCallback, useEffect, useState } from 'react'
import { Drawer } from '@mui/material'
import { LayoutGrid, Star, History, Menu, X, Search, ShieldCheck, ChevronRight } from 'lucide-react'
import { categories } from '../registry'
import ToolSearch, { useSearchShortcut } from './ToolSearch'

const sections = [
  { id: 'all', label: 'All tools', icon: LayoutGrid, href: '#' },
  { id: 'favorites', label: 'Favorites', icon: Star, href: '#/favorites' },
  { id: 'recent', label: 'Recent', icon: History, href: '#/recent' },
]

function Brand({ onClick }) {
  return (
    <a className="brand" href="#" aria-label="Filezard home" onClick={onClick}>
      <img src="/filezard.svg" alt="" width="40" height="40" />
      Filezard
    </a>
  )
}

export default function Navbar({ searchOpen, setSearchOpen, route, library, onSelectTool, resetSearch }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const active = route.tool?.category || route.category?.id || route.view
  const openSearch = useCallback(() => {
    const field = document.getElementById('catalog-search')
    setDrawerOpen(false)
    if (!field) return setSearchOpen(true)
    window.scrollTo(0, 0)
    field.focus({ preventScroll: true })
    field.select()
  }, [setSearchOpen])
  useSearchShortcut(openSearch)

  useEffect(() => {
    const track = () => setScrolled(window.scrollY > 240)
    track()
    window.addEventListener('scroll', track, { passive: true })
    return () => window.removeEventListener('scroll', track)
  }, [])

  function navigate(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    setDrawerOpen(false)
    resetSearch()
    if (e.currentTarget.hash === window.location.hash) window.scrollTo(0, 0)
  }

  const menu = (
    <>
      <div className="sidebar-top">
        <Brand onClick={navigate} />
        <button className="icon-action close-nav" onClick={() => setDrawerOpen(false)} aria-label="Close menu"><X /></button>
      </div>
      <nav className="sidebar-links" aria-label="Tools">
        {sections.map(section => (
          <a key={section.id} href={section.href} onClick={navigate} aria-current={active === section.id ? 'page' : undefined}>
            <section.icon size={19} />
            {section.label}
            {section.id === 'favorites' && library.favorites.length > 0 && <span>{library.favorites.length}</span>}
          </a>
        ))}
        <h2>Categories</h2>
        {categories.map(c => (
          <a key={c.id} href={'#/category/' + c.id} onClick={navigate} aria-current={active === c.id ? 'page' : undefined} data-category={c.id}>
            <c.icon size={18} />
            {c.id === 'media' || c.id === 'social' ? c.name : c.short}
            <span>{c.tools.length}</span>
          </a>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <a href="#privacy" onClick={navigate}><ShieldCheck size={19} />Private by default<ChevronRight size={15} /></a>
      </div>
    </>
  )

  return (
    <>
      <aside className="sidebar">{menu}</aside>
      <header className="mobile-bar">
        <button className="icon-action" aria-label="Open tools menu" onClick={() => setDrawerOpen(true)}><Menu /></button>
        <Brand onClick={navigate} />
        <button className="icon-action" aria-label="Search tools" onClick={openSearch}><Search size={21} /></button>
      </header>
      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} slotProps={{ paper: { className: 'mobile-drawer' } }}>
        {menu}
      </Drawer>
      {scrolled && <button className="floating-search" title="Search tools" aria-label="Search tools" onClick={openSearch}><Search size={21} /></button>}
      <ToolSearch open={searchOpen} onClose={() => setSearchOpen(false)} onSelectTool={onSelectTool} />
    </>
  )
}
