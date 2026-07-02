import { useState, useMemo } from 'react'
import type { Recipe, Inventory, ExpirationInfo } from '../types'
import { FOOD_LABELS } from '../constants'
import { scoreRecipes } from '../utils/foodUtils'

const DIFF: Record<string, string> = {
  'Ușor':    'bg-green-50 text-green-700 border-green-200',
  'Mediu':   'bg-amber-50 text-amber-700 border-amber-200',
  'Dificil': 'bg-red-50   text-red-600   border-red-200',
}

interface Props {
  recipes:     Recipe[]
  inventory:   Inventory
  expiration?: Record<string, ExpirationInfo>
}

export default function RecipeList({ recipes, inventory, expiration }: Props) {
  const [shuffled, setShuffled] = useState<Recipe[]>([])

  // Dacă avem date de expirare, folosim algoritmul de scoring
  // Altfel folosim logica simplă originală (compatibilitate modul real fără expirare)
  const scored = useMemo(() => {
    if (!expiration || Object.keys(expiration).length === 0) return null
    const base = shuffled.length ? shuffled : recipes
    return scoreRecipes(base, inventory, expiration)
  }, [recipes, inventory, expiration, shuffled])

  const displayed = scored ?? (shuffled.length ? shuffled : recipes)

  const hasIngredient = (ing: string) => (inventory[ing] ?? 0) > 0

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-gray-800">Rețete recomandate</span>
        <button
          onClick={() => setShuffled([...recipes].sort(() => Math.random() - 0.5))}
          className="px-3 py-1.5 text-xs rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 border border-gray-200 transition-all font-medium"
        >
          ⟳ Amestecă
        </button>
      </div>

      {displayed.length === 0 ? (
        <div className="py-10 text-center text-gray-400 text-sm">Adaugă alimente pentru rețete</div>
      ) : (
        <div className="space-y-3">
          {displayed.slice(0, 4).map(r => {
            const sc       = scored?.find(s => s.id === r.id)
            const available = sc?.available ?? r.ingrediente.filter(hasIngredient)
            const expiring  = sc?.expiring  ?? []
            const expired   = sc?.expired   ?? []
            const total     = r.ingrediente.length
            const pct       = Math.round((available.length / total) * 100)
            const hasExpired = expired.length > 0

            return (
              <div
                key={r.id}
                className={`border rounded-xl p-4 transition-all duration-200 ${
                  expiring.length > 0
                    ? 'bg-amber-50/50 border-amber-200 hover:border-amber-300'
                    : hasExpired
                      ? 'bg-red-50/30 border-red-200 hover:border-red-300'
                      : 'bg-gray-50 border-gray-200 hover:border-gray-300 hover:shadow-sm'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <span className="font-semibold text-gray-800 text-sm">{r.nume}</span>
                  <span className={`shrink-0 px-2 py-0.5 text-xs rounded-full border font-medium ${DIFF[r.dificultate] ?? ''}`}>
                    {r.dificultate}
                  </span>
                </div>

                {/* Motivul recomandării */}
                {sc && (
                  <p className="text-xs text-gray-500 mb-2 italic leading-relaxed">
                    {sc.reason}
                  </p>
                )}

                <div className="flex items-center gap-3 mb-3">
                  <span className="text-xs text-gray-400">{r.timp}</span>
                  <span className="text-xs text-gray-300">·</span>
                  <span className="text-xs text-gray-400">{available.length}/{total} ingrediente</span>
                  <div className="flex-1 h-1 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        expiring.length > 0 ? 'bg-amber-400' : 'bg-green-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {r.ingrediente.map(ing => {
                    const inStock   = hasIngredient(ing)
                    const isExp     = expiring.includes(ing)
                    const isExpired = expired.includes(ing)

                    let cls = 'bg-white text-gray-400 border-gray-200'
                    if (isExpired)    cls = 'bg-red-50 text-red-600 border-red-200'
                    else if (isExp)   cls = 'bg-amber-50 text-amber-700 border-amber-300'
                    else if (inStock) cls = 'bg-green-50 text-green-700 border-green-200'

                    return (
                      <span
                        key={ing}
                        className={`px-2 py-0.5 text-xs rounded-full border font-medium transition-colors ${cls}`}
                      >
                        {FOOD_LABELS[ing] ?? ing}
                        {isExp     && ' !'}
                        {isExpired && ' !!'}
                      </span>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
