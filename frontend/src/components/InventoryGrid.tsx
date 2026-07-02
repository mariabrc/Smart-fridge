import { useState, useCallback } from 'react'
import { FOOD_LABELS, FLASK } from '../constants'
import { useInventoryFull } from '../hooks/useInventoryFull'
import type { FoodStatus, InventoryItemFull } from '../types'

// ── Status badge configuration ────────────────────────────────────────────

interface BadgeStyle { readonly label: string; readonly bg: string; readonly text: string; readonly border: string; readonly row: string }

const STATUS: Record<FoodStatus, BadgeStyle> = {
  'Fresh':             { label: 'Proaspăt',         bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  row: ''                        },
  'Consume soon':      { label: 'Consumă curând',   bg: 'bg-amber-50',  text: 'text-amber-700',  border: 'border-amber-200',  row: 'bg-amber-50/40'          },
  'Consume urgently':  { label: 'Consumă urgent',   bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', row: 'bg-orange-50/50'         },
  'Expired':           { label: 'Expirat',          bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200',    row: 'bg-red-50/50'            },
  'Temperature risk':  { label: 'Risc temperatură', bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200',    row: 'bg-red-50/50'            },
}

// ── Stat card helper ──────────────────────────────────────────────────────

function Stat({ label, value, color }: { readonly label: string; readonly value: number; readonly color: string }) {
  return (
    <div className="bg-gray-50 rounded-xl p-3 text-center border border-gray-100">
      <div className={`text-2xl font-bold ${color}`}>{value}</div>
      <div className="text-xs text-gray-400 mt-0.5">{label}</div>
    </div>
  )
}

// ── Inline expiration date editor ─────────────────────────────────────────

function ExpirationEditor({
  item,
  onSave,
  onClear,
}: {
  readonly item:    InventoryItemFull
  readonly onSave:  (date: string) => void
  readonly onClear: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [value,   setValue]   = useState(item.expiration_date ?? '')

  if (!editing && !item.expiration_date) {
    return (
      <button
        onClick={() => { setValue(''); setEditing(true) }}
        className="text-xs text-gray-400 hover:text-gray-600 underline-offset-2 hover:underline transition-colors"
      >
        Adaugă
      </button>
    )
  }

  if (!editing) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-gray-700">
        {item.expiration_date}
        <button
          onClick={() => { setValue(item.expiration_date ?? ''); setEditing(true) }}
          className="text-gray-400 hover:text-blue-500 transition-colors"
          title="Editează"
        >
          ✎
        </button>
        <button
          onClick={onClear}
          className="text-gray-400 hover:text-red-500 transition-colors"
          title="Șterge data"
        >
          ×
        </button>
      </span>
    )
  }

  return (
    <span className="flex items-center gap-1">
      <input
        type="date"
        value={value}
        onChange={e => setValue(e.target.value)}
        className="text-xs border border-gray-300 rounded px-1.5 py-0.5 focus:outline-none focus:border-blue-400"
      />
      <button
        disabled={!value}
        onClick={() => { onSave(value); setEditing(false) }}
        className="text-xs px-1.5 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors"
      >
        OK
      </button>
      <button
        onClick={() => setEditing(false)}
        className="text-xs text-gray-400 hover:text-gray-600 transition-colors"
      >
        ✕
      </button>
    </span>
  )
}

// ── Main component ────────────────────────────────────────────────────────

export default function InventoryGrid() {
  const { items, tempAlert, loading, reload, setOpened, setExpiration } = useInventoryFull()

  const handleRemove = useCallback(async (aliment: string) => {
    try {
      await fetch(`${FLASK}/inventar/${encodeURIComponent(aliment)}/remove`, { method: 'POST' })
      reload()
    } catch { /* silent */ }
  }, [reload])

  const addToShopping = useCallback(async (aliment: string) => {
    try {
      await fetch(`${FLASK}/shopping`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ produs: FOOD_LABELS[aliment] ?? aliment, cantitate: '1' }),
      })
    } catch { /* silent */ }
  }, [])

  // ── Derived stats ──────────────────────────────────────────────────────
  const totalQty  = items.reduce((s, it) => s + it.cantitate, 0)
  const urgent    = items.filter(it => it.food_status === 'Consume urgently' || it.food_status === 'Expired').length
  const tempRisk  = items.filter(it => it.food_status === 'Temperature risk').length

  // Items with qty = 0 not yet in shopping list
  const emptyItems = items.filter(it => it.cantitate === 0)

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-4 shadow-sm">

      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="font-semibold text-gray-800">Inventar</span>
        <button
          onClick={reload}
          className="text-xs px-2 py-1 rounded bg-gray-100 hover:bg-gray-200 text-gray-500 border border-gray-200 transition-colors"
        >
          ↺ Reîncarcă
        </button>
      </div>

      {/* Temperature alert banner */}
      {tempAlert && (
        <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          Temperatura frigorificului a depășit pragul recomandat. Produsele sensibile sunt la risc.
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3">
        <Stat label="clase"         value={items.length} color="text-amber-600" />
        <Stat label="total bucăți"  value={totalQty}     color="text-gray-800"  />
        <Stat label="de consumat"   value={urgent}       color={urgent   > 0 ? 'text-red-600'    : 'text-gray-400'} />
        <Stat label="risc temp."    value={tempRisk}     color={tempRisk > 0 ? 'text-red-600'    : 'text-gray-400'} />
      </div>

      {/* Shopping suggestion for empty items */}
      {emptyItems.length > 0 && (
        <div className="px-3 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-700 space-y-1">
          <div className="font-medium">Produse epuizate — adaugă la lista de cumpărături:</div>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {emptyItems.map(it => (
              <button
                key={it.aliment}
                onClick={() => addToShopping(it.aliment)}
                className="px-2 py-0.5 rounded-full bg-blue-100 hover:bg-blue-200 text-blue-700 border border-blue-200 transition-colors"
              >
                + {FOOD_LABELS[it.aliment] ?? it.aliment}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Table */}
      {loading && (
        <div className="py-8 text-center text-sm text-gray-400">Se încarcă…</div>
      )}
      {!loading && items.length === 0 && (
        <div className="py-8 text-center text-sm text-gray-400">
          Niciun aliment detectat încă
        </div>
      )}
      {!loading && items.length > 0 && (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 border-b border-gray-100">
                <th className="text-left py-2 px-2 font-medium">Produs</th>
                <th className="text-center py-2 px-2 font-medium w-12">Cant.</th>
                <th className="text-left py-2 px-2 font-medium">Stare ambalaj</th>
                <th className="text-left py-2 px-2 font-medium">Deschis la</th>
                <th className="text-left py-2 px-2 font-medium">Data expirare</th>
                <th className="text-left py-2 px-2 font-medium">Status</th>
                <th className="py-2 px-2 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {items.map(item => {
                const st = STATUS[item.food_status ?? 'Fresh']
                return (
                  <tr key={item.aliment} className={`transition-colors hover:bg-gray-50 ${st.row}`}>

                    {/* Product name */}
                    <td className="py-2.5 px-2 font-medium text-gray-800">
                      {FOOD_LABELS[item.aliment] ?? item.aliment}
                    </td>

                    {/* Quantity */}
                    <td className="py-2.5 px-2 text-center">
                      <span className={`font-bold ${item.cantitate < 2 ? 'text-red-500' : 'text-gray-800'}`}>
                        {item.cantitate}
                      </span>
                    </td>

                    {/* Opened / Unopened toggle */}
                    <td className="py-2.5 px-2">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setOpened(item.aliment, 'unopened')}
                          className={`px-2 py-0.5 rounded-l-full text-xs border transition-colors ${
                            item.opened_status === 'unopened'
                              ? 'bg-gray-800 text-white border-gray-800'
                              : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'
                          }`}
                        >
                          Nedeschis
                        </button>
                        <button
                          onClick={() => setOpened(item.aliment, 'opened')}
                          className={`px-2 py-0.5 rounded-r-full text-xs border transition-colors ${
                            item.opened_status === 'opened'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'
                          }`}
                        >
                          Deschis
                        </button>
                      </div>
                    </td>

                    {/* Opened at */}
                    <td className="py-2.5 px-2 text-xs text-gray-500">
                      {item.opened_status === 'opened' && item.opened_at
                        ? item.opened_at.slice(0, 16)
                        : <span className="text-gray-300">—</span>
                      }
                    </td>

                    {/* Expiration date editor */}
                    <td className="py-2.5 px-2">
                      <ExpirationEditor
                        item={item}
                        onSave={date => setExpiration(item.aliment, date)}
                        onClear={() => setExpiration(item.aliment, null)}
                      />
                    </td>

                    {/* Food status badge */}
                    <td className="py-2.5 px-2">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${st.bg} ${st.text} ${st.border}`}>
                        {st.label}
                      </span>
                    </td>

                    {/* Remove button */}
                    <td className="py-2.5 px-2 text-right">
                      <button
                        onClick={() => handleRemove(item.aliment)}
                        title="Elimină o unitate"
                        className="w-6 h-6 rounded-full text-gray-400 hover:text-red-500 hover:bg-red-50 border border-transparent hover:border-red-200 transition-all text-sm leading-none"
                      >
                        −
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
