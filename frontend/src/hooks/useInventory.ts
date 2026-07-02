import { useState, useEffect, useCallback } from 'react'
import type { Inventory, HistoryItem, Recipe } from '../types'

const FLASK = 'http://127.0.0.1:5001'

export function useInventory() {
  const [inventory, setInventory] = useState<Inventory>({})
  const [history,   setHistory]   = useState<HistoryItem[]>([])
  const [recipes,   setRecipes]   = useState<Recipe[]>([])
  const [backendOk, setBackendOk] = useState<boolean | null>(null)

  const fetchInventory = useCallback(async () => {
    try {
      const r = await fetch(`${FLASK}/inventar`)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      setInventory(await r.json())
      setBackendOk(true)
    } catch {
      setBackendOk(false)
    }
  }, [])

  const fetchHistory = useCallback(async () => {
    try {
      const r = await fetch(`${FLASK}/istoric`)
      if (r.ok) setHistory(await r.json())
    } catch { /* silent */ }
  }, [])

  const fetchRecipes = useCallback(async () => {
    try {
      const r = await fetch(`${FLASK}/retete`)
      if (r.ok) setRecipes(await r.json())
    } catch { /* silent */ }
  }, [])

  const refresh = useCallback(() => {
    fetchInventory()
    fetchHistory()
    fetchRecipes()
  }, [fetchInventory, fetchHistory, fetchRecipes])

  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 3000)
    return () => clearInterval(id)
  }, [refresh])

  return { inventory, history, recipes, refresh, backendOk }
}
