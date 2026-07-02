import { useEffect, useRef } from 'react'
import type { Alert } from '../types'

interface Props {
  alerts: Alert[]
  onDismiss: (id: string) => void
  onDismissAll: () => void
}

export default function AlertPanel({ alerts, onDismiss, onDismissAll }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (ref.current && alerts.length > 0) ref.current.scrollTop = 0
  }, [alerts.length])

  if (alerts.length === 0) return null

  return (
    <div className="mx-6 mt-4 space-y-2 animate-slide-in">
      <div className="flex items-center justify-between px-1">
        <span className="text-xs text-gray-500 font-medium">{alerts.length} alertă{alerts.length > 1 ? 'e' : ''} nouă</span>
        <button
          onClick={onDismissAll}
          className="text-xs text-gray-400 hover:text-gray-700 transition-colors"
        >
          Șterge toate
        </button>
      </div>
      <div ref={ref} className="flex flex-col gap-2 max-h-40 overflow-y-auto">
        {alerts.map(a => {
          const style = a.removed
            ? 'bg-red-50 border-red-200'
            : a.nou
              ? 'bg-green-50 border-green-200'
              : 'bg-amber-50 border-amber-200'
          let textColor = 'text-amber-700'
          let label     = 'Actualizat: '
          if (a.removed) { textColor = 'text-red-600';   label = 'Eliminat: '     }
          else if (a.nou){ textColor = 'text-green-700'; label = 'Nou detectat: ' }

          return (
            <div key={a.id} className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-sm animate-slide-in ${style}`}>
              <div className="flex-1 min-w-0">
                <p className={`font-medium text-sm ${textColor}`}>
                  {label}<span className="text-gray-800">{a.aliment}</span>
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {a.removed ? 'Nu mai este în frigider' : `Cantitate: ${a.cantitate}`} · {a.timestamp}
                </p>
              </div>
              <button
                onClick={() => onDismiss(a.id)}
                className="text-gray-400 hover:text-gray-700 transition-colors text-lg leading-none"
              >
                ×
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
