import { useState, useEffect } from 'react'
import type { ShoppingItem } from '../types'
import { FLASK } from '../constants'

export default function ShoppingList() {
  const [items,     setItems]     = useState<ShoppingItem[]>([])
  const [newProdus, setNewProdus] = useState('')
  const [newQty,    setNewQty]    = useState('')

  const load = async () => {
    const r = await fetch(`${FLASK}/shopping`)
    setItems(await r.json())
  }

  useEffect(() => { load() }, [])

  const add = async () => {
    if (!newProdus.trim()) return
    await fetch(`${FLASK}/shopping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ produs: newProdus.trim(), cantitate: newQty.trim() }),
    })
    setNewProdus('')
    setNewQty('')
    load()
  }

  const toggle = async (id: number) => { await fetch(`${FLASK}/shopping/${id}`, { method: 'PATCH' });  load() }
  const remove = async (id: number) => { await fetch(`${FLASK}/shopping/${id}`, { method: 'DELETE' }); load() }

  const remaining = items.filter(i => !i.bifat).length

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-gray-800">Lista de cumpărături</span>
        <span className="text-xs text-gray-400">{remaining} rămase</span>
      </div>

      {/* Add row */}
      <div className="flex gap-2">
        <input
          className="flex-1 min-w-0 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-green-400 focus:bg-white transition-colors"
          placeholder="Adaugă produs..."
          value={newProdus}
          onChange={e => setNewProdus(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
        />
        <input
          className="w-24 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-green-400 focus:bg-white transition-colors"
          placeholder="Cant."
          value={newQty}
          onChange={e => setNewQty(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
        />
        <button
          onClick={add}
          className="px-4 py-2 rounded-lg bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 text-sm font-semibold transition-all"
        >
          +
        </button>
      </div>

      {/* Items */}
      <div className="space-y-0.5 overflow-y-auto max-h-80">
        {items.length === 0 && (
          <div className="py-10 text-center text-gray-400 text-sm">Lista goală</div>
        )}
        {items.map(item => (
          <div key={item.id} className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 group transition-colors">
            <button
              onClick={() => toggle(item.id)}
              className={`w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center text-xs transition-all
                ${item.bifat
                  ? 'bg-green-500 border-green-500 text-white'
                  : 'border-gray-300 hover:border-green-400'}`}
            >
              {item.bifat && '✓'}
            </button>
            <span className={`flex-1 text-sm transition-colors ${item.bifat ? 'line-through text-gray-400' : 'text-gray-700'}`}>
              {item.produs}
            </span>
            {item.cantitate && (
              <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                {item.cantitate}
              </span>
            )}
            <button
              onClick={() => remove(item.id)}
              className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-400 transition-all text-lg leading-none"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
