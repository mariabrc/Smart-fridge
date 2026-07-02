import type { HistoryItem } from '../types'
import { FOOD_LABELS } from '../constants'

interface Props {
  history: HistoryItem[]
}

export default function HistoryLog({ history }: Props) {
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-gray-800">Istoric activitate</span>
        <span className="text-xs text-gray-400">{history.length} intrări</span>
      </div>

      <div className="space-y-0.5 overflow-y-auto max-h-96">
        {history.length === 0 && (
          <div className="py-10 text-center text-gray-400 text-sm">Nicio activitate înregistrată</div>
        )}
        {history.slice(0, 15).map((item, i) => {
          const added = item.actiune === 'adaugat'
          return (
            <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 transition-colors group">
              <div className={`w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-[10px] font-bold uppercase
                ${added ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                {(FOOD_LABELS[item.aliment] ?? item.aliment).slice(0, 2)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-700 truncate">{FOOD_LABELS[item.aliment] ?? item.aliment}</p>
                <p className="text-xs text-gray-400">{item.timestamp.slice(0, 10)}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">{item.timestamp.slice(11, 16)}</span>
                <span className={`px-2 py-0.5 text-xs rounded-full border font-medium
                  ${added
                    ? 'bg-green-50 text-green-700 border-green-200'
                    : 'bg-red-50 text-red-600 border-red-200'}`}>
                  {item.actiune}
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
