import { useEffect, useRef } from 'react'
import type { Alert } from '../types'

const FLASK = 'http://127.0.0.1:5001'

type SSEHandlers = {
  onDetection: (alert: Alert) => void
}

export function useSSE({ onDetection }: SSEHandlers) {
  const esRef = useRef<EventSource | null>(null)

  useEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout>

    function connect() {
      const es = new EventSource(`${FLASK}/events`)
      esRef.current = es

      es.addEventListener('detection', (e) => {
        const data = JSON.parse(e.data)
        onDetection({
          id:        crypto.randomUUID(),
          aliment:   data.aliment,
          cantitate: data.cantitate,
          timestamp: data.timestamp,
          nou:       data.nou,
        })
      })

      es.addEventListener('removed', (e) => {
        const data = JSON.parse(e.data)
        onDetection({
          id:        crypto.randomUUID(),
          aliment:   data.aliment,
          cantitate: 0,
          timestamp: data.timestamp,
          nou:       false,
          removed:   true,
        })
      })

      es.onerror = () => {
        es.close()
        retryTimer = setTimeout(connect, 3000)
      }
    }

    connect()

    return () => {
      clearTimeout(retryTimer)
      esRef.current?.close()
    }
  }, [])
}
