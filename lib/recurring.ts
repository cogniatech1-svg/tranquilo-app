import type { Expense } from './types'

export interface RecurringRule {
  id: string
  concept: string
  amount: number
  pocketId: string
  frequency: 'monthly' | 'yearly'
  dayOfMonth: number
  /** Mes del año para las reglas anuales, del 1 al 12. */
  monthOfYear?: number
  startMonth: string
  endMonth?: string
  active: boolean
  autoRegister?: boolean
}

export interface ExpectedExpense {
  ruleId: string
  concept: string
  amount: number
  pocketId: string
  date: string
}

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
    return leapYear ? 29 : 28
  }

  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

export function expectedForMonth(rules: RecurringRule[], month: string): ExpectedExpense[] {
  if (!monthPattern.test(month)) return []

  const monthNumber = Number(month.slice(5))
  const lastDay = daysInMonth(Number(month.slice(0, 4)), monthNumber)
  const expected: ExpectedExpense[] = []

  for (const rule of rules) {
    const { id, concept, amount, pocketId, frequency, dayOfMonth, startMonth, endMonth, active } =
      rule
    if (!active || !monthPattern.test(startMonth) || startMonth > month) continue
    if (endMonth !== undefined && (!monthPattern.test(endMonth) || endMonth < month)) continue
    if (frequency !== 'monthly' && (frequency !== 'yearly' || rule.monthOfYear !== monthNumber)) {
      continue
    }
    if (!Number.isInteger(amount) || amount <= 0 || !concept.trim()) continue
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) continue

    const day = String(Math.min(dayOfMonth, lastDay)).padStart(2, '0')
    expected.push({ ruleId: id, concept, amount, pocketId, date: month + '-' + day })
  }

  return expected.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.concept.localeCompare(b.concept, 'es', {
        sensitivity: 'accent',
      })
  )
}

function matchKey(concept: string, amount: number): string {
  const normalized = concept
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
  return JSON.stringify([normalized, amount])
}

export function pendingForMonth(
  rules: RecurringRule[],
  month: string,
  registered: Expense[]
): ExpectedExpense[] {
  const counts = new Map<string, number>()
  for (const expense of registered) {
    if (expense.date.slice(0, 7) !== month) continue
    const key = matchKey(expense.concept, expense.amount)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  return expectedForMonth(rules, month).filter(({ concept, amount }) => {
    const key = matchKey(concept, amount)
    const count = counts.get(key) ?? 0
    if (count === 0) return true
    counts.set(key, count - 1)
    return false
  })
}

export function dueAutoRules(
  rules: RecurringRule[],
  month: string,
  today: string,
  registered: Expense[],
  processed: ReadonlySet<string>
): ExpectedExpense[] {
  if (month !== today.slice(0, 7)) return []

  const automatic = new Set(rules.filter((rule) => rule.autoRegister === true).map(({ id }) => id))
  return pendingForMonth(rules, month, registered).filter(
    ({ ruleId, date }) =>
      automatic.has(ruleId) && date <= today && !processed.has(ruleId + ':' + month)
  )
}
