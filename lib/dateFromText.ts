const MONTHS: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
}

export interface DateFromText {
  /** YYYY-MM-DD si el texto menciona una fecha válida y no futura. */
  date: string | null
  /** El texto sin la mención de la fecha, para leer monto y concepto. */
  rest: string
}

const toKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// "1 diciembre", "1ro de diciembre", "el primero de diciembre", "15 de marzo de 2025".
// El día no puede venir pegado a otro número ni a $ . , para no confundirlo con un monto.
const DAY_MONTH = new RegExp(
  '(?<![\\p{L}\\d$.,])(?:(?:el|del)\\s+)?' +
    '(primero|[12]\\d|3[01]|0?[1-9])(?:\\s?(?:ro|ero|°|º))?' +
    '\\s+(?:de\\s+)?(' +
    Object.keys(MONTHS).join('|') +
    ')(?:\\s+(?:de\\s+|del\\s+)?(20\\d{2}))?(?![\\p{L}\\d])',
  'iu'
)

const RELATIVE = /(?<![\p{L}\d])(anteayer|antier|ayer|hoy)(?![\p{L}\d])/iu

const clean = (s: string) => s.replace(/\s{2,}/g, ' ').trim()

/**
 * Busca una fecha escrita (o dictada) dentro del texto de un movimiento.
 * Sin año, usa el año en curso; si el mes aún no ha llegado, el año anterior.
 * Una fecha futura dentro del mes en curso, o imposible, se ignora.
 */
export function extractDateFromText(text: string, today: Date = new Date()): DateFromText {
  const none = { date: null, rest: text }

  const match = DAY_MONTH.exec(text)
  if (match) {
    const day = match[1].toLowerCase() === 'primero' ? 1 : parseInt(match[1], 10)
    const month = MONTHS[match[2].toLowerCase()]
    let year = match[3] ? parseInt(match[3], 10) : today.getFullYear()
    if (!match[3] && month > today.getMonth() + 1) year -= 1

    const d = new Date(year, month - 1, day, 12)
    if (d.getMonth() !== month - 1 || d.getDate() !== day) return none
    if (toKey(d) > toKey(today)) return none
    return {
      date: toKey(d),
      rest: clean(text.slice(0, match.index) + ' ' + text.slice(match.index + match[0].length)),
    }
  }

  const rel = RELATIVE.exec(text)
  if (rel) {
    const word = rel[1].toLowerCase()
    const back = word === 'hoy' ? 0 : word === 'ayer' ? 1 : 2
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 12)
    return {
      date: toKey(d),
      rest: clean(text.slice(0, rel.index) + ' ' + text.slice(rel.index + rel[0].length)),
    }
  }

  return none
}
