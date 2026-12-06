import { capitalizeWords } from './migrations'
import type { RecurringRule } from './recurring'
import type { MonthRecord } from './types'
import type { Investment, InvestmentPayment } from './types/investment'
import { sumPaymentsByMonth } from './yearlyBalance'

export interface ExportSource {
  history: Record<string, MonthRecord>
  investments: Investment[]
  payments: InvestmentPayment[]
  rules: RecurringRule[]
}

type ExportCell = string | number | Date | null
type ExportRow = ExportCell[]

function sheet(name: string, headers: string[], rows: ExportRow[]) {
  return { name, headers, rows }
}

const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0)
function dateCell(date: string) {
  const value = new Date(date.slice(0, 10) + 'T00:00:00Z')
  return Number.isNaN(value.getTime()) ? date : value
}
const yesNo = (value?: boolean) => (value ? 'Sí' : 'No')

export function listExportMonths({ history, payments }: ExportSource) {
  const months = new Set(payments.map(({ date }) => date.slice(0, 7)))
  for (const [month, record] of Object.entries(history)) {
    const { income, savings, manualBudget, expenses, extraIncomes, pockets } = record
    if (
      income ||
      savings ||
      manualBudget ||
      expenses?.length ||
      extraIncomes?.length ||
      pockets?.length
    ) {
      months.add(month)
    }
  }
  return [...months].sort()
}

export function buildExportData(source: ExportSource, period: string) {
  const { history, payments, investments, rules } = source
  const months = listExportMonths(source).filter((month) => period === 'all' || period === month)
  const selectedPayments = payments.filter(
    ({ date }) => period === 'all' || date.slice(0, 7) === period
  )
  const paidByMonth = sumPaymentsByMonth(selectedPayments)
  const investmentNames = new Map(investments.map(({ id, name }) => [id, name]))
  const pocketNames = new Map<string, string>()
  for (const record of Object.values(history)) {
    for (const pocket of record.pockets ?? [])
      pocketNames.set(pocket.id, capitalizeWords(pocket.name))
  }

  const summary: ExportRow[] = []
  const expenses: ExportRow[] = []
  const incomes: ExportRow[] = []
  const pockets: ExportRow[] = []
  const csv: string[][] = []
  const totals = [0, 0, 0, 0, 0]

  for (const month of months) {
    const record = history[month]
    const base = record?.income ?? 0
    const monthExpenses = record?.expenses ?? []
    const monthIncomes = record?.extraIncomes ?? []
    const extra = sum(monthIncomes)
    const spent = sum(monthExpenses)
    const paid = paidByMonth[month] ?? 0
    const amounts = [base, extra, spent, paid, base + extra - spent - paid]
    summary.push([month, ...amounts])
    amounts.forEach((amount, index) => {
      totals[index] += amount
    })

    const monthPockets = record?.pockets ?? []
    const names = new Map(monthPockets.map(({ id, name }) => [id, name]))
    const spentByPocket = new Map<string, number>()
    if (monthExpenses.length) expenses.push([month])
    for (const { date, pocketId, concept, amount } of monthExpenses) {
      const csvName = pocketNames.get(pocketId) ?? pocketId ?? ''
      expenses.push([
        dateCell(date),
        names.get(pocketId) ?? (csvName || 'Sin bolsillo'),
        concept ?? '',
        amount,
      ])
      csv.push([date.slice(0, 10), 'gasto', csvName, pocketId ?? '', String(amount), concept ?? ''])
      spentByPocket.set(pocketId, (spentByPocket.get(pocketId) ?? 0) + amount)
    }
    if (monthExpenses.length) expenses.push(['Subtotal', null, null, spent])

    if (base) incomes.push([dateCell(month + '-01'), 'Base', 'Ingreso base', base])
    for (const { date, concept, amount } of monthIncomes) {
      const day = date.slice(0, 10)
      const description = concept ?? ''
      incomes.push([dateCell(day), 'Extra', description, amount])
      csv.push([day, 'ingreso', 'Ingresos', 'ingresos', String(amount), description])
    }
    for (const { id, name, budget } of monthPockets) {
      const pocketSpent = spentByPocket.get(id) ?? 0
      pockets.push([month, name, budget, pocketSpent, budget - pocketSpent])
    }
  }

  const sheets = [
    sheet(
      'Resumen',
      ['Mes', 'Ingreso base', 'Ingresos extra', 'Gastos', 'Pagos de inversión', 'Balance del mes'],
      [...summary, ['Totales', ...totals]]
    ),
    sheet('Gastos', ['Fecha', 'Bolsillo', 'Concepto', 'Monto'], expenses),
    sheet('Ingresos', ['Fecha', 'Tipo', 'Concepto', 'Monto'], incomes),
    sheet('Bolsillos', ['Mes', 'Bolsillo', 'Presupuesto', 'Gastado', 'Queda'], pockets),
    sheet(
      'Inversiones',
      ['Fecha', 'Inversión', 'Nota', 'Monto'],
      selectedPayments.map(({ date, investmentId, notes, amount }) => [
        dateCell(date),
        investmentNames.get(investmentId) ?? investmentId,
        notes ?? '',
        amount,
      ])
    ),
    sheet(
      'Recurrentes',
      ['Concepto', 'Monto', 'Bolsillo', 'Día', 'Frecuencia', 'Activa', 'Automática'],
      rules.map((rule) => [
        rule.concept,
        rule.amount,
        pocketNames.get(rule.pocketId) ?? rule.pocketId,
        rule.dayOfMonth,
        rule.frequency === 'monthly' ? 'Mensual' : 'Anual',
        yesNo(rule.active),
        yesNo(rule.autoRegister),
      ])
    ),
  ].filter(({ rows }) => rows.length)

  csv.sort((a, b) => b[0].localeCompare(a[0]))
  return {
    sheets,
    csv: [['Fecha', 'Tipo', 'Categoría', 'pocketId', 'Monto', 'Descripción'], ...csv],
  }
}
