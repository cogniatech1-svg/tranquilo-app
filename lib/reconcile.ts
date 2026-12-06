/**
 * Cuadre con la cuenta y dinero que se debe.
 *
 * Funciones puras. No cambian "Total disponible": parten de él.
 */

export interface Debt {
  id: string
  concept: string
  amount: number
  /** Fecha límite (AAAA-MM-DD), opcional. */
  dueDate?: string
  /**
   * true: ya está registrada en la app como gasto o pago de inversión, pero el dinero
   * todavía no ha salido de la cuenta. false: la app todavía no la ha descontado.
   */
  deducted: boolean
  paid: boolean
}

export interface BalanceSummary {
  /** Lo que queda según los registros de la app. */
  appBalance: number
  /** Deudas sin pagar que la app todavía no ha descontado. */
  owedNotDeducted: number
  /** Deudas sin pagar que la app ya descontó: ese dinero sigue en la cuenta. */
  owedDeducted: number
  /** Lo que de verdad se puede gastar. */
  realAvailable: number
  /** Lo que debería haber hoy en la cuenta y en efectivo. */
  expectedInAccount: number
}

const isValidAmount = (amount: number) => Number.isFinite(amount) && amount > 0

export function summarizeBalance(
  totalAvailable: number,
  monthExpenses: number,
  debts: Debt[]
): BalanceSummary {
  const owed = (deducted: boolean) =>
    debts
      .filter((d) => !d.paid && d.deducted === deducted && isValidAmount(d.amount))
      .reduce((sum, d) => sum + d.amount, 0)

  const appBalance = totalAvailable - monthExpenses
  const owedNotDeducted = owed(false)
  const owedDeducted = owed(true)

  return {
    appBalance,
    owedNotDeducted,
    owedDeducted,
    realAvailable: appBalance - owedNotDeducted,
    expectedInAccount: appBalance + owedDeducted,
  }
}

export type CheckStatus = 'matches' | 'missing_expenses' | 'extra_money'

export interface BalanceCheck {
  /** Dinero real menos el esperado. Negativo: falta dinero en la cuenta. */
  difference: number
  status: CheckStatus
}

export function checkBalance(actualInAccount: number, expectedInAccount: number): BalanceCheck {
  const difference = Math.round(actualInAccount - expectedInAccount)
  if (difference === 0) return { difference: 0, status: 'matches' }
  return { difference, status: difference < 0 ? 'missing_expenses' : 'extra_money' }
}
