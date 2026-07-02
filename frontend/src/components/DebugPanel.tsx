import { useRef, useEffect, useState } from 'react'
import type { DebugLog } from '../types'

interface Props {
  logs: DebugLog[]
  onClear: () => void
}

const TYPE_COLOR: Record<string, string> = {
  info: '#888',
  detection: '#2ecc71',
  error: '#e74c3c',
  sse: '#c9a84c',
}

export default function DebugPanel({ logs, onClear }: Props) {
  const [open, setOpen] = useState(true)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs.length, open])

  return (
    <div className="debug-panel">
      <div className="debug-header" onClick={() => setOpen(o => !o)}>
        <span>🔧 Debug Console</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="debug-count">{logs.length} logs</span>
          <button className="btn-clear" onClick={e => { e.stopPropagation(); onClear() }}>Clear</button>
          <span>{open ? '▼' : '▶'}</span>
        </div>
      </div>
      {open && (
        <div className="debug-body">
          {logs.slice(-100).map(l => (
            <div key={l.id} className="debug-line">
              <span className="debug-ts">{l.ts}</span>
              <span className="debug-type" style={{ color: TYPE_COLOR[l.type] }}>
                [{l.type.toUpperCase()}]
              </span>
              <span className="debug-msg">{l.message}</span>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      )}
    </div>
  )
}
