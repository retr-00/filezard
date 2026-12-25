import React, { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import { getTool } from '../registry'

// Store tool IDs only. Recent tools are scoped to this tab.
function useToolIds(storage, key) {
  const [ids, setIds] = useState(() => {
    try {
      const saved = JSON.parse(window[storage].getItem(key))
      if (Array.isArray(saved)) return [...new Set(saved.filter(id => typeof id === 'string' && getTool(id)))]
    } catch { /* Storage may be unavailable in private browsing. */ }
    return []
  })

  useEffect(() => {
    try {
      if (ids.length) window[storage].setItem(key, JSON.stringify(ids))
      else window[storage].removeItem(key)
    } catch { /* Keep the in-memory list when storage is disabled. */ }
  }, [ids, storage, key])
  return [ids, setIds]
}

export function useLibrary(activeTool) {
  const [favorites, setFavorites] = useToolIds('localStorage', 'filezard.favorites')
  const [recent, setRecent] = useToolIds('sessionStorage', 'filezard.recent')
  const [layout, setLayout] = useState('grid')

  useEffect(() => {
    if (activeTool) {
      setRecent(ids => [activeTool.id, ...ids.filter(id => id !== activeTool.id)].slice(0, 20))
    }
  }, [activeTool, setRecent])

  function toggleFavorite(id) {
    setFavorites(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id])
  }
  return { favorites, toggleFavorite, recent, clearRecent: () => setRecent([]), layout, setLayout }
}

export function FavoriteButton({ tool, library }) {
  const saved = library.favorites.includes(tool.id)
  const label = saved ? 'Remove ' + tool.name + ' from favorites' : 'Add ' + tool.name + ' to favorites'
  return (
    <button className="favorite-button" aria-pressed={saved} aria-label={label} title={label}
      onClick={() => library.toggleFavorite(tool.id)}>
      <Star size={18} strokeWidth={1.8} fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}
