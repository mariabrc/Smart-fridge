import { useState, useEffect, useCallback } from 'react'
import type { SensorData } from '../types'

const FLASK = 'http://127.0.0.1:5001'

export function useSensors() {
  const [sensors, setSensors] = useState<SensorData>({
    temperature: null,
    humidity:    null,
    door:        'unknown',
    alert:       false,
    timestamp:   null,
  })
  const [lock,     setLock]     = useState<'locked' | 'unlocked'>('locked')
  const [lastSeen, setLastSeen] = useState<number | null>(null)

  const fetchSensors = useCallback(async () => {
    try {
      const r = await fetch(`${FLASK}/api/sensors`)
      if (r.ok) {
        const data = await r.json()
        if (data.temperature !== null) { setSensors(data); setLastSeen(Date.now()) }
      }
    } catch { /* silent */ }
  }, [])

  const fetchLock = useCallback(async () => {
    try {
      const r = await fetch(`${FLASK}/api/lock`)
      if (r.ok) { const d = await r.json(); setLock(d.command) }
    } catch { /* silent */ }
  }, [])

  const toggleLock = useCallback(async () => {
    const next = lock === 'locked' ? 'unlocked' : 'locked'
    try {
      await fetch(`${FLASK}/api/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: next }),
      })
      setLock(next)
    } catch { /* silent */ }
  }, [lock])

  useEffect(() => {
    fetchSensors()
    fetchLock()

    const pollId = setInterval(fetchLock, 3000)

    let es: EventSource | null = null
    let retryTimer: ReturnType<typeof setTimeout>

    function connect() {
      es = new EventSource(`${FLASK}/events`)
      es.addEventListener('sensors', (e) => {
        const data = JSON.parse(e.data)
        setSensors(data)
        setLastSeen(Date.now())
      })
      es.onerror = () => { es?.close(); retryTimer = setTimeout(connect, 3000) }
    }

    connect()

    return () => {
      clearInterval(pollId)
      clearTimeout(retryTimer)
      es?.close()
    }
  }, [fetchSensors, fetchLock])

  return { sensors, lock, lastSeen, toggleLock }
}
