import { FOOD_LABELS } from '../constants'
import { useInventoryFull } from '../hooks/useInventoryFull'
import type { FoodStatus } from '../types'

// ── Priority config per status ────────────────────────────────────────────

interface StatusMeta {
  readonly priority: number
  readonly label:    string
  readonly bg:       string
  readonly text:     string
  readonly border:   string
  readonly dot:      string
}

const STATUS_META: Record<FoodStatus, StatusMeta> = {
  'Expired':            { priority: 5, label: 'Expirat',          bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200',    dot: 'bg-red-500'    },
  'Temperature risk':   { priority: 4, label: 'Risc temperatură', bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200',    dot: 'bg-red-500'    },
  'Consume urgently':   { priority: 3, label: 'Consumă urgent',   bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', dot: 'bg-orange-500' },
  'Consume soon':       { priority: 2, label: 'Consumă curând',   bg: 'bg-amber-50',  text: 'text-amber-700',  border: 'border-amber-200',  dot: 'bg-amber-400'  },
  'Fresh':              { priority: 0, label: 'Proaspăt',         bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  dot: 'bg-green-400'  },
}

function reasonText(item: {
  aliment:         string
  opened_status:   string
  opened_at:       string | null
  expiration_date: string | null
  food_status?:    FoodStatus
}): string {
  if (item.food_status === 'Expired')
    return `Data de expirare (${item.expiration_date}) a trecut.`
  if (item.food_status === 'Temperature risk')
    return 'Temperatura frigorificului a depășit pragul — produs sensibil.'
  if (item.food_status === 'Consume urgently') {
    if (item.expiration_date) return `Expiră pe ${item.expiration_date}.`
    if (item.opened_at)       return `Deschis pe ${item.opened_at.slice(0, 10)} — depășit intervalul recomandat.`
  }
  if (item.food_status === 'Consume soon') {
    if (item.expiration_date) return `Expiră pe ${item.expiration_date}.`
    if (item.opened_status === 'opened') return 'Produs sensibil — deschis, consumați curând.'
  }
  return ''
}

// ── Component ─────────────────────────────────────────────────────────────

export default function RecommendedConsumption() {
  const { items, loading } = useInventoryFull()

  const recommended = items
    .filter(it => it.food_status && STATUS_META[it.food_status].priority >= 2)
    .sort((a, b) =>
      STATUS_META[b.food_status ?? 'Fresh'].priority -
      STATUS_META[a.food_status ?? 'Fresh'].priority
    )

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-4 shadow-sm">

      <div>
        <h2 className="font-semibold text-gray-800">Consum recomandat</h2>
        <p className="text-xs text-gray-400 mt-0.5">
          Produse prioritizate după risc — consumați mai întâi
        </p>
      </div>

      {loading && (
        <div className="py-6 text-center text-sm text-gray-400">Se încarcă…</div>
      )}

      {!loading && recommended.length === 0 && (
        <div className="py-6 text-center text-sm text-gray-400">
          Toate produsele din inventar sunt în stare bună.
        </div>
      )}

      {!loading && recommended.length > 0 && (
        <ul className="space-y-2">
          {recommended.map(item => {
            const meta   = STATUS_META[item.food_status ?? 'Fresh']
            const reason = reasonText(item)
            return (
              <li
                key={item.aliment}
                className={`flex items-start gap-3 px-3 py-2.5 rounded-xl border ${meta.bg} ${meta.border}`}
              >
                {/* Priority dot */}
                <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${meta.dot}`} />

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-semibold text-sm ${meta.text}`}>
                      {FOOD_LABELS[item.aliment] ?? item.aliment}
                    </span>
                    <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full border ${meta.bg} ${meta.text} ${meta.border}`}>
                      {meta.label}
                    </span>
                    <span className="text-xs text-gray-500">
                      {item.cantitate} {item.cantitate === 1 ? 'bucată' : 'bucăți'}
                    </span>
                  </div>
                  {reason && (
                    <p className={`text-xs mt-0.5 ${meta.text} opacity-80`}>{reason}</p>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
