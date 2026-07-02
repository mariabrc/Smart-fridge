import { useState, useEffect, useCallback } from 'react'
import { FLASK } from '../constants'

type CamType = 'external' | 'builtin'

export default function WebcamView() {
  const [active,      setActive]      = useState(false)
  const [activeType,  setActiveType]  = useState<CamType>('external')
  const [modelLoaded, setModelLoaded] = useState(false)
  const [streamError, setStreamError] = useState(false)
  const [checking,    setChecking]    = useState(true)

  const checkStatus = useCallback(async () => {
    try {
      const r = await fetch(`${FLASK}/camera/status`)
      const d = await r.json()
      setActive(d.active)
      setActiveType(d.type ?? 'external')
      setModelLoaded(d.model_loaded)
      setChecking(false)
    } catch { setChecking(false) }
  }, [])

  useEffect(() => {
    checkStatus()
    const t = setInterval(checkStatus, 8000)
    return () => clearInterval(t)
  }, [checkStatus])

  const startCamera = async (type: CamType) => {
    try {
      const r = await fetch(`${FLASK}/camera/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      })
      const d = await r.json()
      setActive(d.active)
      setActiveType(type)
      setStreamError(false)
    } catch { /* logged server-side */ }
  }

  const stopCamera = async () => {
    try {
      await fetch(`${FLASK}/camera/stop`, { method: 'POST' })
      setActive(false)
    } catch { /* logged server-side */ }
  }

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-4 shadow-sm">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-gray-800">📷 Camera Frigider</span>
          <span className={`px-2 py-0.5 text-xs rounded-full font-medium border ${
            modelLoaded
              ? 'bg-green-50 text-green-700 border-green-200'
              : 'bg-amber-50 text-amber-700 border-amber-200'
          }`}>
            {modelLoaded ? '🧠 YOLO ON' : '⚠️ Fără model'}
          </span>
        </div>

        {/* Camera controls — rearranged */}
        <div className="flex items-center gap-2">
          {/* Source group */}
          <div className="flex p-0.5 bg-gray-100 rounded-lg gap-0.5">
            <button
              onClick={() => startCamera('external')}
              disabled={checking}
              className={`px-3 py-1.5 text-xs rounded-md font-medium transition-all ${
                active && activeType === 'external'
                  ? 'bg-white text-green-700 shadow-sm border border-gray-200'
                  : 'text-gray-500 hover:text-gray-800 hover:bg-white/60'
              }`}
            >
              📷 Externă
            </button>
            <button
              onClick={() => startCamera('builtin')}
              disabled={checking}
              className={`px-3 py-1.5 text-xs rounded-md font-medium transition-all ${
                active && activeType === 'builtin'
                  ? 'bg-white text-green-700 shadow-sm border border-gray-200'
                  : 'text-gray-500 hover:text-gray-800 hover:bg-white/60'
              }`}
            >
              📸 Laptop
            </button>
          </div>

          {/* Separate Stop button */}
          {active && (
            <button
              onClick={stopCamera}
              className="px-3 py-1.5 text-xs rounded-lg font-medium bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-all"
            >
              ■ Stop
            </button>
          )}
        </div>
      </div>

      {/* Stream */}
      <div className="relative rounded-xl overflow-hidden bg-gray-100 border border-gray-200" style={{ aspectRatio: '4/3' }}>
        {active && !streamError ? (
          <img
            src={`${FLASK}/video_feed`}
            className="w-full h-full object-cover"
            alt="Live fridge feed"
            onError={() => setStreamError(true)}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-gray-400">
            <span className="text-4xl">📷</span>
            {streamError
              ? <p className="text-sm text-red-500">Eroare stream — repornește camera</p>
              : <p className="text-sm">{checking ? 'Se conectează...' : 'Camera inactivă'}</p>}
            {!active && !checking && (
              <p className="text-xs text-gray-400 mt-1">
                Alege sursa din butoanele de sus
              </p>
            )}
          </div>
        )}

        {/* Live overlay */}
        {active && modelLoaded && (
          <div className="absolute bottom-3 left-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-sm border border-green-500/30">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse-dot" />
            <span className="text-xs text-green-300 font-medium">Detecție activă</span>
          </div>
        )}
      </div>

      {!modelLoaded && (
        <p className="text-xs text-gray-400">
          Rulează{' '}
          <code className="text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">python train.py</code>
          {' '}pentru a genera modelul YOLO.
        </p>
      )}
    </div>
  )
}
