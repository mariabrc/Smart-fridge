import { useState, useEffect, useCallback } from 'react'
import { FLASK, FOOD_LABELS } from '../constants'

interface DbData {
  inventar: { id: number; aliment: string; cantitate: number }[]
  detectii: { id: number; aliment: string; actiune: string; timestamp: string }[]
  shopping: { id: number; produs: string; cantitate: string; bifat: boolean }[]
}

type Tab = 'inventar' | 'detectii' | 'shopping'

export default function DatabaseAdmin() {
  const [data,    setData]    = useState<DbData | null>(null)
  const [tab,     setTab]     = useState<Tab>('inventar')
  const [loading, setLoading] = useState(true)
  const [msg,     setMsg]     = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`${FLASK}/admin/db`)
      setData(await r.json())
    } catch {
      setMsg('Eroare la conectarea cu backend-ul')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const action = async (url: string, confirm_msg: string) => {
    if (!globalThis.confirm(confirm_msg)) return
    await fetch(`${FLASK}${url}`, { method: 'POST' })
    setMsg('✓ Acțiune executată')
    setTimeout(() => setMsg(''), 3000)
    load()
  }

  const TABS: { id: Tab; label: string; count: () => number }[] = [
    { id: 'inventar', label: 'Inventar',    count: () => data?.inventar.length ?? 0 },
    { id: 'detectii', label: 'Detecții',    count: () => data?.detectii.length ?? 0 },
    { id: 'shopping', label: 'Cumpărături', count: () => data?.shopping.length ?? 0 },
  ]

  return (
    <div className="space-y-5">

      {/* Header */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-semibold text-gray-800">Administrare Bază de Date</h2>
            <p className="text-xs text-gray-400 mt-0.5">fridge.db — SQLite</p>
          </div>
          <button
            onClick={load}
            className="px-3 py-1.5 text-xs rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 border border-gray-200 transition-all"
          >
            ⟳ Reîncarcă
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {TABS.map(t => (
            <div key={t.id} className="bg-gray-50 rounded-xl p-3 border border-gray-100 text-center">
              <div className="text-2xl font-bold text-gray-900">{t.count()}</div>
              <div className="text-xs text-gray-400 mt-0.5">{t.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">Acțiuni</h3>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => action('/admin/db/reset-inventory', 'Resetezi inventarul? Toate cantitățile vor fi șterse.')}
            className="flex flex-col items-center justify-center gap-1 py-4 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 transition-all font-medium"
          >
            <span className="text-xl">🔄</span>
            <span className="text-sm font-semibold">Resetează inventarul</span>
            <span className="text-xs text-amber-500 font-normal">Șterge toate cantitățile</span>
          </button>
          <button
            onClick={() => action('/admin/db/clear-history', 'Ștergi tot istoricul detecțiilor?')}
            className="flex flex-col items-center justify-center gap-1 py-4 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 transition-all font-medium"
          >
            <span className="text-xl">🗑️</span>
            <span className="text-sm font-semibold">Șterge istoricul</span>
            <span className="text-xs text-red-400 font-normal">Elimină toate detecțiile</span>
          </button>
        </div>
        {msg && <p className="mt-3 text-xs text-green-600 font-medium">{msg}</p>}
      </div>

      {/* Table viewer */}
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="flex border-b border-gray-100">
          {TABS.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 px-4 py-3 text-sm transition-all font-medium
                ${tab === t.id
                  ? 'text-green-700 border-b-2 border-green-500 bg-green-50/50'
                  : 'text-gray-400 hover:text-gray-700 hover:bg-gray-50'}`}
            >
              {t.label}
              <span className="ml-1.5 text-xs opacity-60">({t.count()})</span>
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="py-12 text-center text-gray-400 text-sm">Se încarcă...</div>
          ) : (
            <>
              {tab === 'inventar' && (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-left bg-gray-50">
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">ID</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Aliment</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Cantitate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.inventar.length === 0 && (
                      <tr><td colSpan={3} className="px-4 py-8 text-center text-gray-400">Inventar gol</td></tr>
                    )}
                    {data?.inventar.map(row => (
                      <tr key={row.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3 text-gray-400 text-xs">{row.id}</td>
                        <td className="px-4 py-3 text-gray-700">
                          {FOOD_LABELS[row.aliment] ?? row.aliment}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs border font-medium
                            ${row.cantitate < 2
                              ? 'bg-red-50 text-red-600 border-red-200'
                              : 'bg-green-50 text-green-700 border-green-200'}`}>
                            {row.cantitate}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'detectii' && (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-left bg-gray-50">
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">ID</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Aliment</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Acțiune</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Data și ora</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.detectii.length === 0 && (
                      <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">Nicio detecție</td></tr>
                    )}
                    {data?.detectii.map(row => (
                      <tr key={row.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3 text-gray-400 text-xs">{row.id}</td>
                        <td className="px-4 py-3 text-gray-700">
                          {FOOD_LABELS[row.aliment] ?? row.aliment}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs border font-medium
                            ${row.actiune === 'adaugat'
                              ? 'bg-green-50 text-green-700 border-green-200'
                              : 'bg-red-50 text-red-600 border-red-200'}`}>
                            {row.actiune}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-400 text-xs">{row.timestamp}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'shopping' && (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-left bg-gray-50">
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">ID</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Produs</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Cantitate</th>
                      <th className="px-4 py-3 text-xs text-gray-400 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.shopping.length === 0 && (
                      <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">Lista goală</td></tr>
                    )}
                    {data?.shopping.map(row => (
                      <tr key={row.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3 text-gray-400 text-xs">{row.id}</td>
                        <td className={`px-4 py-3 ${row.bifat ? 'text-gray-400 line-through' : 'text-gray-700'}`}>{row.produs}</td>
                        <td className="px-4 py-3 text-gray-400 text-xs">{row.cantitate || '—'}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs border font-medium
                            ${row.bifat
                              ? 'bg-green-50 text-green-700 border-green-200'
                              : 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                            {row.bifat ? 'cumpărat' : 'de cumpărat'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
