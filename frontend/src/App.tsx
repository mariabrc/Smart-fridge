import { useState, useCallback, useMemo } from 'react'
import type { Alert } from './types'
import { useSSE } from './hooks/useSSE'
import { useInventory } from './hooks/useInventory'
import { computeExpirationFromHistory } from './utils/foodUtils'
import WebcamView from './components/WebcamView'
import InventoryGrid from './components/InventoryGrid'
import AlertPanel from './components/AlertPanel'
import RecipeList from './components/RecipeList'
import HistoryLog from './components/HistoryLog'
import ShoppingList from './components/ShoppingList'
import DatabaseAdmin from './components/DatabaseAdmin'
import SensorPanel from './components/SensorPanel'
import Charts from './components/Charts'
import LiveDetections from './components/LiveDetections'

type Page = 'dashboard' | 'inventar' | 'retete' | 'shopping' | 'istoric' | 'charts' | 'admin'

const NAV: { id: Page; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard'   },
  { id: 'inventar',  label: 'Inventar'    },
  { id: 'retete',    label: 'Rețete'      },
  { id: 'shopping',  label: 'Cumpărături' },
  { id: 'istoric',   label: 'Istoric'     },
  { id: 'charts',    label: 'Grafice'     },
  { id: 'admin',     label: 'Admin'       },
]

export default function App() {
  const [page,       setPage]       = useState<Page>('dashboard')
  const [alerts,     setAlerts]     = useState<Alert[]>([])
  const [lastUpdate, setLastUpdate] = useState('')

  const handleDetection = useCallback((alert: Alert) => {
    setAlerts(prev => [alert, ...prev].slice(0, 10))
    setLastUpdate(new Date().toLocaleTimeString('ro-RO'))
  }, [])

  useSSE({ onDetection: handleDetection })
  const { inventory, history, recipes, refresh, backendOk } = useInventory()

  const expiration = useMemo(
    () => computeExpirationFromHistory(history, inventory),
    [history, inventory]
  )

  const dismissAlert  = (id: string) => setAlerts(prev => prev.filter(a => a.id !== id))
  const dismissAll    = () => setAlerts([])

  return (
    <div className="min-h-screen" style={{ background: '#f1f5f4' }}>

      <header className="sticky top-0 z-30" style={{ background: '#0d1f1a', borderBottom: '1px solid #1a3329' }}>
        <div className="flex items-center h-14 px-6 gap-10">

          <div className="flex items-center gap-2.5 shrink-0 select-none">
            <div className="text-white font-bold text-sm leading-none tracking-tight">
              Frigiderul tău
            </div>
          </div>

          <nav className="flex items-end h-full gap-1 flex-1">
            {NAV.map(n => (
              <button
                key={n.id}
                onClick={() => setPage(n.id)}
                className={`px-4 h-full text-sm font-medium transition-all duration-150 border-b-2 ${
                  page === n.id
                    ? 'text-white border-emerald-400'
                    : 'text-slate-400 border-transparent hover:text-slate-200 hover:border-slate-600'
                }`}
              >
                {n.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-4 shrink-0">
            {lastUpdate && (
              <span className="text-xs" style={{ color: '#4d8c6f' }}>
                {lastUpdate}
              </span>
            )}

            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full animate-pulse-dot ${
                backendOk === false ? 'bg-red-400' : 'bg-emerald-400'
              }`} />
              <span className="text-xs" style={{ color: '#4d8c6f' }}>
                {backendOk === false ? 'Offline' : 'Live'}
              </span>
            </div>

            <button
              onClick={refresh}
              className="text-xs px-2.5 py-1.5 rounded-md transition-all"
              style={{ background: '#1a3329', color: '#6dbf94', border: '1px solid #1f3d2e' }}
              onMouseOver={e => (e.currentTarget.style.background = '#22403a')}
              onFocus={e    => (e.currentTarget.style.background = '#22403a')}
              onMouseOut={e => (e.currentTarget.style.background = '#1a3329')}
              onBlur={e     => (e.currentTarget.style.background = '#1a3329')}
            >
              ↺ Refresh
            </button>
          </div>
        </div>
      </header>

      {backendOk === false && (
        <div className="mx-6 mt-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-600">
          Flask offline —{' '}
          <code className="text-red-500 bg-red-100 px-1.5 py-0.5 rounded text-xs">
            source venv/bin/activate && python app.py
          </code>
        </div>
      )}

      <AlertPanel alerts={alerts} onDismiss={dismissAlert} onDismissAll={dismissAll} />

      <main className="p-6 space-y-5 max-w-screen-2xl mx-auto">
        {page === 'dashboard' && (
          <>
            <SensorPanel />
            <div className="grid grid-cols-2 gap-5">
              <WebcamView />
              <LiveDetections />
            </div>
            <div className="grid grid-cols-2 gap-5">
              <RecipeList recipes={recipes} inventory={inventory} expiration={expiration} />
              <HistoryLog history={history} />
            </div>
          </>
        )}
        {page === 'inventar' && <InventoryGrid />}
        {page === 'retete'   && <RecipeList recipes={recipes} inventory={inventory} expiration={expiration} />}
        {page === 'shopping' && <ShoppingList />}
        {page === 'istoric'  && <HistoryLog history={history} />}
        {page === 'charts'   && <Charts />}
        {page === 'admin'    && <DatabaseAdmin />}
      </main>
    </div>
  )
}
