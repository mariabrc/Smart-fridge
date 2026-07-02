export type Inventory = Record<string, number>

export type ExpirationStatus = 'fresh' | 'expiring_soon' | 'expired'

export interface ExpirationInfo {
  addedDate:   Date
  expiresDate: Date
  daysLeft:    number
  status:      ExpirationStatus
}

export type FoodStatus =
  | 'Fresh'
  | 'Consume soon'
  | 'Consume urgently'
  | 'Expired'
  | 'Temperature risk'

/**
 * Full inventory item including manually entered fields.
 * YOLO identifies the product category (aliment) and quantity, but cannot
 * determine whether a package is opened or read the printed expiration date.
 * Those two fields are entered manually by the user via the UI.
 */
export interface InventoryItemFull {
  aliment:         string
  cantitate:       number
  opened_status:   'opened' | 'unopened'
  opened_at:       string | null
  expiration_date: string | null
  food_status?:    FoodStatus
  reason?:         string
}

export interface HistoryItem {
  aliment:   string
  actiune:   string
  timestamp: string
}

export interface Recipe {
  id:           number
  nume:         string
  ingrediente:  string[]
  timp:         string
  dificultate:  string
}

export interface ShoppingItem {
  id:        number
  produs:    string
  cantitate: string
  bifat:     boolean
}

export interface Alert {
  id:        string
  aliment:   string
  cantitate: number
  timestamp: string
  nou:       boolean
  removed?:  boolean
}

export interface DebugLog {
  id:      string
  ts:      string
  type:    'info' | 'detection' | 'error' | 'sse'
  message: string
}

export interface SensorData {
  temperature: number | null
  humidity:    number | null
  door:        'open' | 'closed' | 'unknown'
  alert:       boolean
  timestamp:   string | null
}
