import { useState, useEffect, useCallback, useRef } from 'react'
import type { InventoryItemFull } from '../types'
import { computeFoodStatus } from '../utils/foodUtils'

const FLASK = 'http://127.0.0.1:5001'
const POLL_MS = 3000

export interface UseInventoryFullResult {
  items:        InventoryItemFull[]
  tempAlert:    boolean
  loading:      boolean
  reload:       () => void
  setOpened:    (aliment: string, status: 'opened' | 'unopened') => Promise<void>
  setExpiration:(aliment: string, date: string | null) => Promise<void>
}

export function useInventoryFull(): UseInventoryFullResult {
  const [items,     setItems]     = useState<InventoryItemFull[]>([])
  const [tempAlert, setTempAlert] = useState(false)
  const [loading,   setLoading]   = useState(true)

  const fetchReal = useCallback(async () => {
    try {
      const [invRes, sensorRes] = await Promise.all([
        fetch(`${FLASK}/inventar/full`),
        fetch(`${FLASK}/api/sensors`),
      ])

      const alert = sensorRes.ok ? (await sensorRes.json()).alert === true : false
      setTempAlert(alert)

      if (invRes.ok) {
        const raw: Omit<InventoryItemFull, 'food_status'>[] = await invRes.json()
        setItems(
          raw.map(item => ({
            ...item,
            food_status: computeFoodStatus(item, alert),
          }))
        )
      }
    } catch { /* silent — backend may be starting up */ }
    finally { setLoading(false) }
  }, [])

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const reload = useCallback(() => {
    fetchReal()
  }, [fetchReal])

  useEffect(() => {
    setLoading(true)
    reload()
    timerRef.current = setInterval(reload, POLL_MS)
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [reload])

  const setOpened = useCallback(async (aliment: string, status: 'opened' | 'unopened') => {
    try {
      await fetch(`${FLASK}/inventar/${encodeURIComponent(aliment)}/opened`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ status }),
      })
      fetchReal()
    } catch { /* silent */ }
  }, [fetchReal])

  const setExpiration = useCallback(async (aliment: string, date: string | null) => {
    try {
      await fetch(`${FLASK}/inventar/${encodeURIComponent(aliment)}/expiration`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ expiration_date: date }),
      })
      fetchReal()
    } catch { /* silent */ }
  }, [fetchReal])

  return { items, tempAlert, loading, reload, setOpened, setExpiration }
}
