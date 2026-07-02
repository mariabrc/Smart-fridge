import { useState, useEffect, useCallback } from 'react'
import { FOOD_LABELS } from '../constants'

const FLASK = 'http://127.0.0.1:5001'

interface DetectionItem {
  aliment:   string
  cantitate: number
}

interface LiveState {
  items:     DetectionItem[]
  timestamp: string
}

export default function LiveDetections() {
  const [state,   setState]   = useState<LiveState>({ items: [], timestamp: '' })
  const [lastSeen, setLastSeen] = useState<number | null>(null)

  const fetchState = useCallback(async () => {
    try {
      const r = await fetch(`${FLASK}/api/live-detections`)
      if (r.ok) {
        setState(await r.json())
        setLastSeen(Date.now())
      }
    } catch { /* silent */ }
  }, [])

  // Poll REST la fiecare 3s
  useEffect(() => {
    fetchState()
    const id = setInterval(fetchState, 3000)
    return () => clearInterval(id)
  }, [fetchState])

  // SSE — actualizare instantanee la fiecare stable_detections event
  useEffect(() => {
    let es: EventSource | null = null
    let retry: ReturnType<typeof setTimeout>

    function connect() {
      es = new EventSource(`${FLASK}/events`)
      es.addEventListener('stable_detections', (e) => {
        const data = JSON.parse(e.data)
        setState(data)
        setLastSeen(Date.now())
      })
      es.onerror = () => { es?.close(); retry = setTimeout(connect, 3000) }
    }

    connect()
    return () => { clearTimeout(retry); es?.close() }
  }, [])

  const isActive = lastSeen !== null && Date.now() - lastSeen < 15_000
  const empty    = state.items.length === 0

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-4 shadow-sm">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-gray-800">Detecții live</h2>
          <p className="text-xs text-gray-400 mt-0.5">Ce vede camera în frigider acum</p>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-400 animate-pulse' : 'bg-gray-300'}`} />
          <span className="text-xs text-gray-400">{isActive ? 'Activ' : 'Fără semnal'}</span>
        </div>
      </div>

      {/* Content */}
      {empty ? (
        <div className="py-8 text-center text-sm text-gray-400">
          {isActive
            ? 'Niciun aliment detectat stabil în cadru'
            : 'Pornește camera pentru a detecta alimente'}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {state.items.map(item => (
            <div
              key={item.aliment}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200"
            >
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm text-emerald-800 truncate">
                  {FOOD_LABELS[item.aliment] ?? item.aliment}
                </p>
                <p className="text-xs text-emerald-600 mt-0.5">
                  {item.cantitate} {item.cantitate === 1 ? 'bucată' : 'bucăți'} detectate
                </p>
              </div>
              <span className="text-2xl font-bold text-emerald-700 shrink-0">
                {item.cantitate}
              </span>
            </div>
          ))}
        </div>
      )}

      {state.timestamp && (
        <p className="text-[10px] text-gray-300 text-right -mt-1">
          ultima actualizare: {state.timestamp.slice(11, 19)}
        </p>
      )}
    </div>
  )
}
