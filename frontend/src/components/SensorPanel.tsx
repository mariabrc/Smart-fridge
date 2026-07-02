import { useState, useEffect } from 'react'
import { useSensors } from '../hooks/useSensors'

function useAgo(lastSeen: number | null) {
  const [ago, setAgo] = useState('—')
  useEffect(() => {
    function update() {
      if (!lastSeen) { setAgo('—'); return }
      const s = Math.round((Date.now() - lastSeen) / 1000)
      if (s < 60) setAgo(`acum ${s}s`)
      else        setAgo(`acum ${Math.round(s / 60)}m`)
    }
    update()
    const id = setInterval(update, 5000)
    return () => clearInterval(id)
  }, [lastSeen])
  return ago
}

export default function SensorPanel() {
  const { sensors, lock, lastSeen, toggleLock } = useSensors()
  const ago      = useAgo(lastSeen)
  const isOnline = lastSeen !== null && Date.now() - lastSeen < 35000
  const doorOpen = sensors.door === 'open'

  const tempPct = sensors.temperature !== null
    ? Math.max(0, Math.min(100, ((sensors.temperature + 5) / 20) * 100))
    : 0

  const tempColor = sensors.temperature === null ? 'bg-gray-200'
    : sensors.temperature > 8  ? 'bg-red-400'
    : sensors.temperature > 5  ? 'bg-amber-400'
    : 'bg-blue-400'

  return (
    <div className="space-y-2">

      {/* Alertă ușă deschisă */}
      {doorOpen && (
        <div className="animate-door-pulse flex items-center gap-3 px-5 py-3 rounded-xl border border-red-300 text-red-700 font-semibold text-sm">
          🚨 Atenție — ușa frigiderului este deschisă!
        </div>
      )}

      {/* Bara senzori */}
      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden flex divide-x divide-gray-100">

        {/* Temperatură */}
        <div className="flex-1 px-5 py-4 min-w-0">
          <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-widest mb-1">Temperatură</div>
          <div className="text-2xl font-bold text-gray-900 leading-none">
            {sensors.temperature !== null ? `${sensors.temperature.toFixed(1)}°C` : '—'}
          </div>
          <div className="mt-2 h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-700 ${tempColor}`} style={{ width: `${tempPct}%` }} />
          </div>
        </div>

        {/* Umiditate */}
        <div className="flex-1 px-5 py-4 min-w-0">
          <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-widest mb-1">Umiditate</div>
          <div className="text-2xl font-bold text-gray-900 leading-none">
            {sensors.humidity !== null ? `${sensors.humidity.toFixed(1)}%` : '—'}
          </div>
          <div className="mt-2 h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-cyan-400 rounded-full transition-all duration-700"
              style={{ width: `${sensors.humidity !== null ? Math.max(0, Math.min(100, sensors.humidity)) : 0}%` }}
            />
          </div>
        </div>

        {/* Ușă */}
        <div className={`flex-1 px-5 py-4 min-w-0 transition-colors ${doorOpen ? 'bg-red-50' : ''}`}>
          <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-widest mb-1">Ușă frigider</div>
          <div className={`text-2xl font-bold leading-none ${
            doorOpen ? 'text-red-600' :
            sensors.door === 'closed' ? 'text-green-600' : 'text-gray-400'
          }`}>
            {doorOpen ? 'Deschisă' : sensors.door === 'closed' ? 'Închisă' : '—'}
          </div>
          <div className={`mt-2 text-xs font-medium ${
            doorOpen ? 'text-red-500' : sensors.door === 'closed' ? 'text-green-500' : 'text-gray-400'
          }`}>
            {doorOpen ? '⚠️ Atenție!' : sensors.door === 'closed' ? '✓ OK' : 'Fără semnal'}
          </div>
        </div>

        {/* Blocare */}
        <div className="flex-1 px-5 py-4 min-w-0">
          <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-widest mb-1">Blocare</div>
          <div className={`text-2xl font-bold leading-none ${lock === 'locked' ? 'text-green-600' : 'text-amber-600'}`}>
            {lock === 'locked' ? 'Blocat' : 'Deblocat'}
          </div>
          <button
            onClick={toggleLock}
            className={`mt-2 px-3 py-1 text-xs rounded-lg font-semibold border transition-all ${
              lock === 'locked'
                ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                : 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100'
            }`}
          >
            {lock === 'locked' ? '🔓 Deblochează' : '🔒 Blochează'}
          </button>
        </div>

        {/* Status */}
        <div className="px-5 py-4 flex flex-col justify-center gap-2 shrink-0 min-w-[140px]">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${
              isOnline
                ? sensors.alert ? 'bg-amber-500 animate-pulse-dot' : 'bg-green-500 animate-pulse-dot'
                : 'bg-gray-300'
            }`} />
            <span className="text-xs text-gray-600 font-medium">
              {isOnline ? (sensors.alert ? 'Alarmă temp.' : 'Senzor activ') : 'Deconectat'}
            </span>
          </div>
          <div className="text-xs text-gray-400">{ago}</div>
          {sensors.alert && (
            <div className="px-2 py-1 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700 font-medium">
              ⚠️ Temp. ridicată!
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
