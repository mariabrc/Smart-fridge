export const FOOD_LABELS: Record<string, string> = {
  branza:   'Brânză',
  broccoli: 'Broccoli',
  mar:      'Măr',
  ou:       'Ouă',
  lapte:    'Lapte',
  banana:   'Banană',
  carne:    'Carne de vită',
  morcov:   'Morcov',
  iaurt:    'Iaurt',
  pui:      'Carne de pui',
}

export const FOOD_EMOJIS: Record<string, string> = {
  branza:   '',
  broccoli: '',
  mar:      '',
  ou:       '',
  lapte:    '',
  banana:   '',
  carne:    '',
  morcov:   '',
  iaurt:    '',
  pui:      '',
}

export const SENSITIVE_PRODUCTS = new Set([
  'lapte', 'iaurt', 'branza', 'carne', 'pui',
])

export const OPEN_SAFE_HOURS: Record<string, number> = {
  lapte:  72,
  iaurt:  48,
  branza: 120,
  carne:  24,
  pui:    24,
}

export const FLASK = 'http://127.0.0.1:5001'
