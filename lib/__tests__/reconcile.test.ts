import { describe, expect, it } from 'vitest'
import { checkBalance, summarizeBalance, type Debt } from '../reconcile'

const debt = (over: Partial<Debt>): Debt => ({
  id: 'd1',
  concept: 'Préstamo',
  amount: 1000,
  deducted: false,
  paid: false,
  ...over,
})

describe('summarizeBalance', () => {
  it('sin deudas, el disponible real y lo esperado en la cuenta son el saldo de la app', () => {
    expect(summarizeBalance(10000, 3000, [])).toEqual({
      appBalance: 7000,
      owedNotDeducted: 0,
      owedDeducted: 0,
      realAvailable: 7000,
      expectedInAccount: 7000,
    })
  })

  it('una deuda sin descontar baja el disponible real, no lo esperado en la cuenta', () => {
    const result = summarizeBalance(10000, 0, [debt({ amount: 4000 })])
    expect(result.realAvailable).toBe(6000)
    expect(result.expectedInAccount).toBe(10000)
  })

  it('una deuda ya descontada sube lo esperado en la cuenta, no el disponible real', () => {
    const result = summarizeBalance(10000, 0, [debt({ amount: 4000, deducted: true })])
    expect(result.realAvailable).toBe(10000)
    expect(result.expectedInAccount).toBe(14000)
  })

  it('ignora deudas pagadas y montos no válidos', () => {
    const result = summarizeBalance(500, 0, [
      debt({ paid: true }),
      debt({ id: 'd2', amount: -5 }),
      debt({ id: 'd3', amount: Number.NaN }),
    ])
    expect(result.realAvailable).toBe(500)
    expect(result.expectedInAccount).toBe(500)
  })

  it('admite saldo negativo', () => {
    expect(summarizeBalance(1000, 3000, []).appBalance).toBe(-2000)
  })
})

describe('checkBalance', () => {
  it('cuadra cuando la diferencia es cero o menor que un peso', () => {
    expect(checkBalance(5000.2, 5000)).toEqual({ difference: 0, status: 'matches' })
  })

  it('avisa de gastos sin registrar cuando hay menos dinero del esperado', () => {
    expect(checkBalance(4000, 5000)).toEqual({ difference: -1000, status: 'missing_expenses' })
  })

  it('avisa de dinero de más cuando hay más del esperado', () => {
    expect(checkBalance(6000, 5000)).toEqual({ difference: 1000, status: 'extra_money' })
  })
})
