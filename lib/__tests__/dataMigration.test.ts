import { describe, it, expect } from 'vitest'
import { repairMonthRecord, repairStoredData } from '../dataMigration'

const expense = (id: string, concept: string, amount: number, pocketId = 'p1') => ({
  id,
  concept,
  amount,
  pocketId,
  date: '2026-12-03T17:00:00.000Z',
})

const pockets = [{ id: 'p1', name: 'Comida', budget: 0 }]

describe('repairMonthRecord — gastos repetidos', () => {
  it('conserva dos compras idénticas del mismo día (mismo concepto, monto y fecha)', () => {
    const record = {
      income: 0,
      savings: 0,
      pockets,
      extraIncomes: [],
      expenses: [
        expense('a', 'tinto', 2500),
        expense('b', 'tinto', 2500),
        expense('c', 'Tinto ', 2500),
      ],
    }
    const repaired = repairMonthRecord(record)
    expect(repaired.expenses.map((e) => e.id)).toEqual(['a', 'b', 'c'])
  })

  it('elimina un registro realmente repetido (mismo id)', () => {
    const record = {
      income: 0,
      savings: 0,
      pockets,
      extraIncomes: [],
      expenses: [expense('a', 'tinto', 2500), expense('a', 'tinto', 2500)],
    }
    expect(repairMonthRecord(record).expenses).toHaveLength(1)
  })

  it('no pierde ningún gasto distinto', () => {
    const record = {
      income: 0,
      savings: 0,
      pockets,
      extraIncomes: [],
      expenses: [
        expense('a', 'tinto', 2500),
        expense('b', 'almuerzo', 18000),
        expense('c', 'tinto', 3000),
      ],
    }
    expect(repairMonthRecord(record).expenses).toHaveLength(3)
  })
})

describe('repairStoredData — gastos repetidos', () => {
  it('conserva dos compras idénticas del mismo día al cargar el historial completo', () => {
    const data = {
      monthlyHistory: {
        '2026-12': {
          income: 0,
          savings: 0,
          pockets,
          extraIncomes: [],
          expenses: [expense('a', 'pasaje', 2800), expense('b', 'pasaje', 2800)],
        },
      },
    }
    const repaired = repairStoredData(data)
    expect(repaired.monthlyHistory?.['2026-12'].expenses).toHaveLength(2)
  })
})
