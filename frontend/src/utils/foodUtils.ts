import type { Inventory, HistoryItem, Recipe, FoodStatus } from '../types'
import { SENSITIVE_PRODUCTS, OPEN_SAFE_HOURS } from '../constants'

export const SHELF_LIFE_DAYS: Record<string, number> = {
  lapte:    5,
  iaurt:    10,
  carne:    2,
  pui:      2,
  branza:   14,
  broccoli: 5,
  morcov:   10,
  banana:   4,
  mar:      14,
  ou:       21,
}

export type ExpirationStatus = 'fresh' | 'expiring_soon' | 'expired'

export interface ExpirationInfo {
  addedDate:   Date
  expiresDate: Date
  daysLeft:    number
  status:      ExpirationStatus
}

export function computeExpiration(aliment: string, addedDate: Date): ExpirationInfo {
  const shelfDays   = SHELF_LIFE_DAYS[aliment] ?? 7
  const expiresDate = new Date(addedDate.getTime() + shelfDays * 86_400_000)
  const daysLeft    = Math.ceil((expiresDate.getTime() - Date.now()) / 86_400_000)
  const status: ExpirationStatus =
    daysLeft <= 0 ? 'expired' :
    daysLeft <= 3 ? 'expiring_soon' :
    'fresh'
  return { addedDate, expiresDate, daysLeft, status }
}

export function computeExpirationFromHistory(
  history:   HistoryItem[],
  inventory: Inventory,
): Record<string, ExpirationInfo> {
  const earliest: Record<string, Date> = {}
  for (const item of history) {
    if (item.actiune !== 'adaugat') continue
    const d = new Date(item.timestamp)
    if (!earliest[item.aliment] || d < earliest[item.aliment]) {
      earliest[item.aliment] = d
    }
  }
  const result: Record<string, ExpirationInfo> = {}
  for (const aliment of Object.keys(inventory)) {
    result[aliment] = computeExpiration(aliment, earliest[aliment] ?? new Date())
  }
  return result
}

export interface ScoredRecipe extends Recipe {
  score:     number
  reason:    string
  matchPct:  number
  available: string[]
  expiring:  string[]
  expired:   string[]
}

export function scoreRecipes(
  recipes:    Recipe[],
  inventory:  Inventory,
  expiration: Record<string, ExpirationInfo>,
): ScoredRecipe[] {
  return recipes.map(r => {
    const inStock  = r.ingrediente.filter(i => (inventory[i] ?? 0) > 0)
    const expiring = inStock.filter(i => expiration[i]?.status === 'expiring_soon')
    const expired  = inStock.filter(i => expiration[i]?.status === 'expired')

    const score =
      inStock.length  * 2  +
      expiring.length * 3  +
      expired.length  * -10

    const matchPct = Math.round((inStock.length / r.ingrediente.length) * 100)

    let reason = ''
    if (inStock.length === 0) {
      reason = 'Niciun ingredient disponibil în inventar.'
    } else if (expired.length > 0 && expiring.length === 0) {
      reason = `Conține ${expired.join(', ')} (expirat) — se recomandă prudență.`
    } else if (expiring.length > 0) {
      const names = expiring.join(' și ')
      reason = `Recomandat deoarece folosește ${names}, ${
        expiring.length > 1 ? 'care sunt aproape de expirare' : 'care este aproape de expirare'
      }.`
    } else {
      reason = `Disponibil în inventar: ${inStock.join(', ')}.`
    }

    return { ...r, score, reason, matchPct, available: inStock, expiring, expired }
  }).sort((a, b) => b.score - a.score)
}

export function computeFoodStatus(
  item: {
    aliment:         string
    opened_status:   string
    opened_at:       string | null
    expiration_date: string | null
  },
  temperatureAlert: boolean,
): FoodStatus {
  const now = Date.now()

  if (item.expiration_date) {
    const expMs = new Date(item.expiration_date).getTime()
    const daysLeft = (expMs - now) / 86_400_000
    if (daysLeft < 0) return 'Expired'
  }

  if (temperatureAlert && SENSITIVE_PRODUCTS.has(item.aliment)) {
    return 'Temperature risk'
  }

  if (item.expiration_date) {
    const daysLeft = (new Date(item.expiration_date).getTime() - now) / 86_400_000
    if (daysLeft >= 0 && daysLeft <= 1) return 'Consume urgently'
  }
  if (item.opened_status === 'opened' && item.opened_at) {
    const safeHours  = OPEN_SAFE_HOURS[item.aliment] ?? Infinity
    const openedHours = (now - new Date(item.opened_at).getTime()) / 3_600_000
    if (openedHours >= safeHours) return 'Consume urgently'
  }

  if (item.expiration_date) {
    const daysLeft = (new Date(item.expiration_date).getTime() - now) / 86_400_000
    if (daysLeft >= 0 && daysLeft <= 3) return 'Consume soon'
  }
  if (item.opened_status === 'opened' && SENSITIVE_PRODUCTS.has(item.aliment)) {
    return 'Consume soon'
  }

  return 'Fresh'
}
