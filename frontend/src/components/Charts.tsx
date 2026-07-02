import { useEffect, useState, useCallback } from 'react'
import {
  ResponsiveContainer,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine,
  BarChart, Bar, Cell, LabelList,
  ComposedChart, ReferenceArea,
} from 'recharts'
import { FOOD_LABELS } from '../constants'

const API = 'http://127.0.0.1:5001/api/charts'

const TEMP_ALERT      = 8
const DOOR_ALERT_SECS = 300

const BAR_COLORS = [
  '#22c55e','#3b82f6','#f97316','#a855f7','#ec4899',
  '#06b6d4','#eab308','#ef4444','#8b5cf6','#14b8a6',
]

interface SensorPoint  { temperature: number; humidity: number; door: string; timestamp: string }
interface DetectionRow { aliment: string; count: number }
interface RawSegment   { door: string; start: string; end: string }
interface DoorSegment extends RawSegment {
  startMs: number; endMs: number; durationSecs: number
}

function parseSegments(raw: RawSegment[]): DoorSegment[] {
  return raw.map(s => {
    const startMs = new Date(s.start).getTime()
    const endMs   = new Date(s.end).getTime()
    return { ...s, startMs, endMs, durationSecs: (endMs - startMs) / 1000 }
  })
}

const fmtHHMM     = (ts: string) => ts.slice(11, 16)
const fmtMs       = (ms: number) =>
  new Date(ms).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })
const fmtDuration = (secs: number) =>
  secs < 60 ? `${Math.round(secs)}s` : `${Math.round(secs / 60)}m`

// ── Componente standalone (definite în afara Charts) ─────────────────────────

interface SensorTooltipProps {
  readonly active?:  boolean
  readonly payload?: { name: string; value: number; color: string }[]
  readonly label?:   string
}
function SensorTooltip({ active, payload, label }: SensorTooltipProps) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white border border-gray-200 rounded-xl px-3 py-2.5 shadow-lg text-xs space-y-1">
      <p className="text-gray-400 font-medium">{label}</p>
      {payload.map(p => (
        <p key={p.name} className="font-semibold" style={{ color: p.color }}>
          {p.name}: <span>{typeof p.value === 'number' ? p.value.toFixed(1) : '—'}</span>
        </p>
      ))}
    </div>
  )
}

interface DoorTooltipProps {
  readonly active?:  boolean
  readonly payload?: { payload?: { t?: number } }[]
}
function DoorTooltip({ active, payload }: DoorTooltipProps) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white border border-gray-200 rounded-xl px-3 py-2 shadow-lg text-xs text-gray-600">
      {fmtMs(payload[0]?.payload?.t ?? 0)}
    </div>
  )
}

interface EmptyProps { readonly msg: string }
function LegendLabel({ value }: { readonly value: string }) {
  return <span className="text-gray-600">{value}</span>
}

function Empty({ msg }: EmptyProps) {
  return (
    <div className="h-52 flex items-center justify-center text-sm text-gray-400 bg-gray-50 rounded-xl border border-gray-100">
      {msg}
    </div>
  )
}

interface CardProps {
  readonly title:    string
  readonly sub:      string
  readonly extra?:   React.ReactNode
  readonly children: React.ReactNode
}
function Card({ title, sub, extra, children }: CardProps) {
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-gray-800">{title}</h2>
          <p className="text-xs text-gray-400 mt-0.5">{sub}</p>
        </div>
        {extra}
      </div>
      {children}
    </div>
  )
}

// ── Componenta principală ────────────────────────────────────────────────────

export default function Charts() {
  const [sensors,    setSensors]    = useState<SensorPoint[]>([])
  const [detections, setDetections] = useState<DetectionRow[]>([])
  const [door,       setDoor]       = useState<DoorSegment[]>([])
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState('')

  const fetchAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [s, d, dr] = await Promise.all([
        fetch(`${API}/sensors`).then(r => r.json()),
        fetch(`${API}/detections`).then(r => r.json()),
        fetch(`${API}/door`).then(r => r.json()),
      ])
      setSensors(s)
      setDetections(d)
      setDoor(parseSegments(dr))
    } catch {
      setError('Nu s-a putut conecta la backend. Asigură-te că Flask rulează.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
    const id = setInterval(fetchAll, 5000)
    return () => clearInterval(id)
  }, [fetchAll])

  if (loading) return (
    <div className="flex items-center justify-center h-64 text-gray-400 text-sm">
      Se încarcă graficele…
    </div>
  )

  if (error) return (
    <div className="mx-auto max-w-lg mt-10 px-5 py-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600">
      ⚠️ {error}
    </div>
  )

  const doorMin      = door[0]?.startMs ?? 0
  const doorMax      = door[door.length - 1]?.endMs ?? 0
  const dummyDoor    = doorMin ? [{ t: doorMin }, { t: doorMax }] : []
  const openSegs     = door.filter(s => s.door === 'open')
  const alertSegs    = openSegs.filter(s => s.durationSecs >= DOOR_ALERT_SECS)
  const totalOpenSec = openSegs.reduce((a, s) => a + s.durationSecs, 0)

  const sensorSub = sensors.length
    ? `${sensors.length} citiri · ${fmtHHMM(sensors[0].timestamp)} – ${fmtHHMM(sensors[sensors.length - 1].timestamp)}`
    : 'Nicio citire'

  return (
    <div className="space-y-6">

      <div className="flex justify-end">
        <button
          onClick={fetchAll}
          className="px-3 py-1.5 text-xs rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 border border-gray-200 transition-all font-medium"
        >
          ⟳ Reîncarcă toate graficele
        </button>
      </div>

      {/* ══ Grafic 1 — Temperatură & Umiditate ══════════════════════════════ */}
      <Card title="Temperatură & Umiditate" sub={sensorSub}>
        {sensors.length === 0 ? (
          <Empty msg="Nicio citire de senzor stocată — conectează ESP32-ul și trimite date prin WiFi" />
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={sensors} margin={{ top: 8, right: 24, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
              <XAxis
                dataKey="timestamp"
                tickFormatter={fmtHHMM}
                tick={{ fontSize: 11, fill: '#9ca3af' }}
                axisLine={{ stroke: '#e5e7eb' }}
                tickLine={false}
                minTickGap={40}
              />
              <YAxis
                yAxisId="temp"
                domain={['auto', 'auto']}
                tick={{ fontSize: 11, fill: '#f97316' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={v => `${v}°C`}
                width={44}
              />
              <YAxis
                yAxisId="hum"
                orientation="right"
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: '#3b82f6' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={v => `${v}%`}
                width={40}
              />
              <Tooltip content={<SensorTooltip />} />
              <Legend
                wrapperStyle={{ fontSize: 12, paddingTop: 14 }}
                formatter={v => <LegendLabel value={String(v)} />}
              />
              <ReferenceLine
                yAxisId="temp"
                y={TEMP_ALERT}
                stroke="#ef4444"
                strokeDasharray="6 3"
                strokeWidth={1.5}
                label={{ value: `Alertă ${TEMP_ALERT}°C`, position: 'insideTopRight', fontSize: 10, fill: '#ef4444', dy: -4 }}
              />
              <Line yAxisId="temp" dataKey="temperature" name="Temperatură (°C)" stroke="#f97316" strokeWidth={2.5} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
              <Line yAxisId="hum"  dataKey="humidity"    name="Umiditate (%)"    stroke="#3b82f6" strokeWidth={2.5} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </Card>

      {/* ══ Grafic 2 — Frecvență detecții ══════════════════════════════════ */}
      <Card
        title="Frecvență detecții pe clasă"
        sub={detections.length
          ? `${detections.reduce((a, d) => a + d.count, 0)} detecții totale · ${detections.length} clase`
          : 'Nicio detecție'}
      >
        {detections.length === 0 ? (
          <Empty msg="Nicio detecție stocată — pornește camera pentru a detecta alimente" />
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(220, detections.length * 46)}>
            <BarChart data={detections} layout="vertical" margin={{ top: 0, right: 56, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f3f4f6" />
              <XAxis type="number" tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={{ stroke: '#e5e7eb' }} tickLine={false} allowDecimals={false} />
              <YAxis
                dataKey="aliment"
                type="category"
                width={68}
                tick={{ fontSize: 12, fill: '#4b5563' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={v => FOOD_LABELS[v] ?? v}
              />
              <Tooltip
                cursor={{ fill: '#f9fafb' }}
                formatter={val => [val, 'Detecții']}
                labelFormatter={label => FOOD_LABELS[label] ?? label}
                contentStyle={{ fontSize: 12, borderRadius: 10, border: '1px solid #e5e7eb' }}
              />
              <Bar dataKey="count" radius={[0, 8, 8, 0]} maxBarSize={30}>
                {detections.map((row, i) => (
                  <Cell key={row.aliment} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                ))}
                <LabelList dataKey="count" position="right" style={{ fontSize: 12, fill: '#374151', fontWeight: 700 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>

      {/* ══ Grafic 3 — Timeline ușă ════════════════════════════════════════ */}
      <Card
        title="Stare ușă frigider — timeline"
        sub={`Alertă automată la deschidere > ${DOOR_ALERT_SECS / 60} min`}
        extra={
          <div className="flex items-center gap-4 text-xs shrink-0">
            <span className="flex items-center gap-1.5 text-green-600 font-medium"><span className="w-3 h-3 rounded-full bg-green-400 inline-block" />Închisă</span>
            <span className="flex items-center gap-1.5 text-red-500 font-medium"><span className="w-3 h-3 rounded-full bg-red-400 inline-block" />Deschisă</span>
            <span className="flex items-center gap-1.5 text-amber-600 font-medium"><span className="w-3 h-3 rounded-full bg-amber-400 inline-block" />Alertă</span>
          </div>
        }
      >
        {door.length === 0 ? (
          <Empty msg="Nicio dată despre starea ușii — conectează senzorul MC38 la ESP32" />
        ) : (
          <>
            <ResponsiveContainer width="100%" height={120}>
              <ComposedChart data={dummyDoor} margin={{ top: 24, right: 20, left: 0, bottom: 4 }}>
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={[doorMin, doorMax]}
                  tickFormatter={fmtMs}
                  tick={{ fontSize: 11, fill: '#9ca3af' }}
                  axisLine={{ stroke: '#e5e7eb' }}
                  tickLine={false}
                  minTickGap={60}
                />
                <YAxis hide domain={[0, 1]} />
                <Tooltip content={<DoorTooltip />} />

                {door.map(seg => {
                  const isAlert = seg.door === 'open' && seg.durationSecs >= DOOR_ALERT_SECS
                  let fill: string
                  if (seg.door === 'open') {
                    fill = isAlert ? '#f59e0b' : '#ef4444'
                  } else {
                    fill = '#22c55e'
                  }
                  return (
                    <ReferenceArea
                      key={`${seg.start}-${seg.end}`}
                      x1={seg.startMs} x2={seg.endMs}
                      y1={0} y2={1}
                      fill={fill}
                      fillOpacity={seg.door === 'open' ? 0.65 : 0.45}
                      stroke={isAlert ? '#f59e0b' : 'none'}
                      strokeWidth={isAlert ? 1.5 : 0}
                    />
                  )
                })}

                {alertSegs.map(seg => (
                  <ReferenceLine
                    key={`alert-${seg.start}`}
                    x={Math.round((seg.startMs + seg.endMs) / 2)}
                    stroke="#f59e0b"
                    strokeDasharray="4 2"
                    label={{ value: `⚠ ${fmtDuration(seg.durationSecs)}`, position: 'top', fontSize: 10, fill: '#d97706', dy: -6 }}
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>

            {(() => {
              const totalMs = doorMax - doorMin
              const openMs  = openSegs.reduce((a, s) => a + (s.endMs - s.startMs), 0)
              const openPct = totalMs > 0 ? Math.round((openMs / totalMs) * 100) : 0
              return (
                <>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-gray-400">
                      <span>Proporție timp deschis / închis</span>
                      <span className={openPct > 20 ? 'text-red-500 font-semibold' : 'text-green-600 font-semibold'}>
                        {openPct}% deschisă
                      </span>
                    </div>
                    <div className="h-2.5 w-full bg-green-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${openPct}%`, background: openPct > 20 ? '#ef4444' : '#f97316' }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-3">
                    {[
                      { label: 'Deschideri',          value: openSegs.length,           color: 'text-red-500'   },
                      { label: 'Timp total deschisă', value: fmtDuration(totalOpenSec), color: 'text-red-500'   },
                      { label: `Alerte (>${DOOR_ALERT_SECS / 60}min)`, value: alertSegs.length, color: alertSegs.length ? 'text-amber-600' : 'text-gray-400' },
                      { label: '% timp deschisă',     value: `${openPct}%`,             color: openPct > 20 ? 'text-red-500' : 'text-green-600' },
                    ].map(s => (
                      <div key={s.label} className="bg-gray-50 rounded-xl p-3 text-center border border-gray-100">
                        <div className={`text-2xl font-bold ${s.color}`}>{s.value}</div>
                        <div className="text-xs text-gray-400 mt-0.5">{s.label}</div>
                      </div>
                    ))}
                  </div>
                </>
              )
            })()}
          </>
        )}
      </Card>
    </div>
  )
}
