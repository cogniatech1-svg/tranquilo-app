import { describe, it, expect } from 'vitest'
import { extractDateFromText } from '../dateFromText'

const today = new Date(2026, 11, 2, 22, 0) // 2 de diciembre de 2026
const run = (t: string) => extractDateFromText(t, today)

describe('extractDateFromText — fecha con mes', () => {
  it.each([
    'taxi 9000 1 diciembre',
    'taxi 9000 1 de diciembre',
    'taxi 9000 el 1ro de diciembre',
    'taxi 9000 1° diciembre',
    'taxi 9000 primero de diciembre',
    'taxi 9000 del 01 de Diciembre',
  ])('%s', (text) => {
    expect(run(text)).toEqual({ date: '2026-12-01', rest: 'taxi 9000' })
  })

  it('works when the date comes before the amount', () => {
    expect(run('almuerzo 1 de diciembre 18000')).toEqual({
      date: '2026-12-01',
      rest: 'almuerzo 18000',
    })
  })

  it('uses the previous year for a month that has not arrived yet', () => {
    const march = new Date(2027, 2, 10)
    expect(extractDateFromText('regalo 5000 20 de diciembre', march).date).toBe('2026-12-20')
  })

  it('respects an explicit year', () => {
    expect(run('arriendo 800000 5 de abril de 2025').date).toBe('2025-04-05')
  })

  it('ignores a later day of the current month and impossible dates', () => {
    expect(run('cine 20000 15 de diciembre').date).toBeNull()
    expect(run('cine 20000 31 de noviembre').date).toBeNull()
  })
})

describe('extractDateFromText — palabras relativas', () => {
  it('understands ayer, anteayer and hoy', () => {
    expect(run('ayer taxi 9000')).toEqual({ date: '2026-12-01', rest: 'taxi 9000' })
    expect(run('taxi 9000 anteayer').date).toBe('2026-11-30')
    expect(run('taxi 9000 hoy').date).toBe('2026-12-02')
  })
})

describe('extractDateFromText — no confunde montos ni conceptos', () => {
  it.each([
    'arriendo diciembre 800000',
    'arriendo 800000 diciembre',
    'mercado 1.500 mayo',
    'mercado $5 mayo',
    'mayonesa 2 mayonesas 8000',
    'playero 5000',
    'taxi 9000',
    '',
  ])('%s', (text) => {
    expect(run(text)).toEqual({ date: null, rest: text })
  })
})
