import { describe, expect, it } from 'vitest'
import { monthName } from '../exportFiles'

describe('monthName', () => {
  it('escribe el mes en palabras', () => {
    expect(monthName('2026-12')).toBe('Diciembre 2026')
    expect(monthName('2027-01')).toBe('Enero 2027')
  })

  it('deja igual lo que no es un mes', () => {
    for (const value of ['Subtotal', 'Totales', '2026-13', '2026-12-01']) {
      expect(monthName(value)).toBe(value)
    }
  })
})
