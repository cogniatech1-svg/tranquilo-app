import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COUNTRIES } from '../config'
import { calculateFinancialSnapshot } from '../financialEngine'
import { buildHistorial, generateInsights, parseDateString } from '../insightsEngine'
import type { Expense, MonthRecord, Pocket } from '../types'
const config = COUNTRIES.CO
const food = { id: 'comida', name: 'Comida', budget: 0 }
const travel = { id: 'viajes', name: 'Viajes', budget: 0 }
function expense(
  amount: number,
  date = '2026-06-01T12:00:00',
  pocketId = food.id,
  concept = date
): Expense {
  return { id: `${date}-${concept}-${pocketId}`, amount, date, pocketId, concept }
}
function month(overrides: Partial<MonthRecord> = {}): MonthRecord {
  return { income: 0, savings: 0, expenses: [], extraIncomes: [], pockets: [], ...overrides }
}
function historyWithSpending(...amounts: number[]): Record<string, MonthRecord> {
  return Object.fromEntries(
    amounts.map((amount, index) => [
      `2026-0${6 - index}`,
      month({ expenses: amount ? [expense(amount)] : [] }),
    ])
  )
}
function insights({
  day = 2,
  budget = 0,
  income = 0,
  expenses = [expense(100)],
  pockets = [],
  history = {},
}: {
  day?: number
  budget?: number
  income?: number
  expenses?: Expense[]
  pockets?: Pocket[]
  history?: Record<string, MonthRecord>
} = {}) {
  vi.setSystemTime(new Date(2026, 5, day, 12))
  const snapshot = calculateFinancialSnapshot({
    expenses,
    extraIncomes: [],
    pockets,
    monthlyIncome: income,
    monthlySavings: 0,
    currentMonth: '2026-06',
    manualBudget: budget,
  })
  const spentByPocket: Record<string, number> = {}
  for (const { pocketId, amount } of expenses) {
    spentByPocket[pocketId] = (spentByPocket[pocketId] ?? 0) + amount
  }
  return generateInsights(snapshot, expenses, pockets, spentByPocket, history, config)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 5, 15, 12))
})
afterEach(() => vi.useRealTimers())

describe('parseDateString', () => {
  it.each(['2026-06-03', '2026-06-03T23:45:00-05:00', '03/06/2026'])(
    'interpreta %s como el mediodía local del día indicado',
    (value) => {
      expect(parseDateString(value)).toEqual(new Date(2026, 5, 3, 12))
    }
  )
  it.each(['', 'basura'])('devuelve null para %j', (value) => {
    expect(parseDateString(value)).toBeNull()
  })
  // REVISAR: una cadena inválida con separadores devuelve Invalid Date en lugar de null.
  it.each(['basura-total', 'no/es/fecha'])('devuelve Invalid Date para %j', (value) => {
    expect(parseDateString(value)?.getTime()).toBeNaN()
  })
})

describe('buildHistorial', () => {
  const build = (history: Record<string, MonthRecord>, pockets: Pocket[] = []) =>
    buildHistorial(history, pockets, config)
  it('devuelve una lista vacía y ninguna tendencia sin historial', () => {
    expect(build({})).toEqual({ months: [], trendMsg: null })
  })
  it('resume el ingreso, presupuesto, gasto y ahorro de un solo mes', () => {
    expect(
      build({ '2026-06': month({ income: 1000, savings: 200, expenses: [expense(300)] }) })
    ).toEqual({
      months: [
        {
          key: '2026-06',
          name: 'Junio de 2026',
          income: 1000,
          budget: 800,
          totalSpent: 300,
          savings: 700,
          savingsRate: 70,
          topCategory: null,
          vsLast: null,
          isBest: true,
        },
      ],
      trendMsg: null,
    })
  })
  it('limita el historial a los seis meses más recientes y los ordena de nuevo a antiguo', () => {
    const keys = ['2026-02', '2026-06', '2026-01', '2025-12', '2026-03', '2026-05', '2026-04']
    const history = Object.fromEntries(keys.map((key) => [key, month()]))
    expect(build(history).months.map(({ key }) => key)).toEqual([
      '2026-06',
      '2026-05',
      '2026-04',
      '2026-03',
      '2026-02',
      '2026-01',
    ])
  })
  it('deja la tasa de ahorro sin calcular cuando falta el ingreso', () => {
    expect(build(historyWithSpending(300)).months[0]).toMatchObject({
      income: 0,
      budget: 0,
      totalSpent: 300,
      savings: 0,
      savingsRate: null,
      isBest: false,
    })
  })
  it('marca como mejor el mes con la mayor tasa positiva, incluso con menor ahorro absoluto', () => {
    const result = build({
      '2026-06': month({ income: 1000, expenses: [expense(500)] }),
      '2026-05': month({ income: 200, expenses: [expense(20)] }),
      '2026-04': month({ income: 200, expenses: [expense(300)] }),
    })
    expect(result.months.map(({ savingsRate, isBest }) => [savingsRate, isBest])).toEqual([
      [50, false],
      [90, true],
      [-50, false],
    ])
  })
  it('compara con el mes anterior de la lista y omite la comparación si gastó cero', () => {
    expect(build(historyWithSpending(120, 100, 0, 50)).months.map(({ vsLast }) => vsLast)).toEqual([
      20,
      null,
      -100,
      null,
    ])
  })
  it('elige la categoría con mayor gasto acumulado y usa su nombre actual', () => {
    const history = {
      '2026-06': month({
        expenses: [expense(60), expense(60), expense(100, '2026-06-02', travel.id)],
      }),
    }
    expect(build(history, [food, travel]).months[0].topCategory).toBe('Comida')
    expect(build(history, [travel]).months[0].topCategory).toBeNull()
  })
  it.each([
    [[300, 200, 100], 'han aumentado 3 meses seguidos'],
    [[100, 200, 300], '3 meses reduciendo gastos'],
    [[150, 100, 200], 'Gastaste 50% más que el mes pasado'],
    [[50, 100, 0], 'Gastaste 50% menos que el mes pasado'],
    [[150, 100], 'Gastaste 50% más que el mes pasado'],
    [[50, 100], 'Gastaste 50% menos que el mes pasado'],
  ] as const)('describe la tendencia para %j', (amounts, expected) => {
    expect(build(historyWithSpending(...amounts)).trendMsg).toContain(expected)
  })
  // REVISAR: con dos meses iguales afirma que se gastó 0% menos; con tres, omite el mensaje.
  it('describe el empate solo cuando hay dos meses', () => {
    expect(build(historyWithSpending(100, 100)).trendMsg).toContain('Gastaste 0% menos')
    expect(build(historyWithSpending(100, 100, 100)).trendMsg).toBeNull()
  })
})

describe('generateInsights', () => {
  it('devuelve ningún insight sin gastos', () => {
    expect(insights({ expenses: [], income: 1000, day: 15 })).toEqual({
      primary: null,
      secondary: [],
    })
  })
  it('omite comparaciones temporales al comienzo del mes', () => {
    expect(insights({ income: 1000, day: 2, history: historyWithSpending(0, 500) })).toEqual({
      primary: null,
      secondary: [],
    })
  })
  it('destaca el ahorro disponible y lo compara con el mes anterior', () => {
    const result = insights({
      day: 3,
      income: 1000,
      history: {
        '2026-05': month({ income: 500, expenses: [expense(100)] }),
      },
    })
    expect(result.primary).toMatchObject({
      kind: 'positive',
      title: expect.stringMatching(/^Ahorro disponible: .*\(90%\)$/),
      body: expect.stringContaining('El mes pasado te quedaron libres'),
      action: expect.stringContaining('quedan 27 días'),
    })
  })
  it('sugiere una reducción si el ahorro queda por debajo del 10%', () => {
    expect(insights({ day: 3, income: 105 }).primary).toMatchObject({
      kind: 'info',
      action: expect.stringContaining('llevaría tu ahorro al 10%'),
    })
  })
  it('informa la tasa al cierre del mes', () => {
    expect(insights({ day: 30, income: 1000 }).primary?.action).toBe(
      'Cerraste el mes con 90% de tus ingresos ahorrados.'
    )
  })
  it('advierte si los gastos superan los ingresos', () => {
    expect(insights({ day: 3, income: 50 }).primary).toMatchObject({
      kind: 'warning',
      title: expect.stringMatching(/^Déficit:/),
    })
  })
  it.each([
    [80, 'warning', 'Presupuesto superado'],
    [200, 'warning', 'por encima del ritmo ideal'],
    [2000, 'positive', 'alineado con tu presupuesto'],
    [1000, 'info', 'dentro de un margen razonable'],
  ])('evalúa el ritmo para un presupuesto de %i', (budget, kind, title) => {
    expect(insights({ budget }).primary).toMatchObject({
      kind,
      title: expect.stringContaining(title),
    })
  })
  it('prioriza el bolsillo con el mayor exceso absoluto e incluye su gasto anterior', () => {
    const expenses = [expense(300), expense(150, '2026-06-01', travel.id)]
    const result = insights({
      budget: 600,
      expenses,
      pockets: [
        { ...food, budget: 200 },
        { ...travel, budget: 70 },
      ],
      history: { '2026-05': month({ expenses: [expense(275)] }) },
    })
    expect(result.secondary[0]).toMatchObject({
      kind: 'warning',
      title: expect.stringMatching(/^Comida: excedido .*\(\+50%\)$/),
      body: expect.stringContaining('El mes pasado:'),
    })
    expect(result.secondary[0].body).toContain('disponibles del presupuesto total')
  })
  it.each([
    [100, 'warning', '+50%', 'Reducir'],
    [140, 'info', '+7%', 'Reducir'],
    [200, 'info', '-25%', 'Buen control'],
  ])(
    'compara la categoría principal con un gasto anterior de %i',
    (previous, kind, percent, action) => {
      expect(
        insights({
          day: 3,
          pockets: [food],
          expenses: [expense(150)],
          history: { '2026-05': month({ expenses: [expense(previous)] }) },
        }).primary
      ).toMatchObject({
        kind,
        title: expect.stringContaining(`(${percent} vs. mes pasado)`),
        action: expect.stringContaining(action),
      })
    }
  )
  // REVISAR: la categoría con el mismo gasto muestra -0% y un ahorro inexistente.
  it('presenta el empate de categoría como una reducción de cero', () => {
    const result = insights({ pockets: [food], history: historyWithSpending(0, 100) })
    expect(result.primary?.title).toContain('(-0% vs. mes pasado)')
    expect(result.primary?.action).toContain('menos que el mes pasado')
  })
  it.each([
    [200, 'disponibles en este bolsillo'],
    [0, 'Revisa si el gasto'],
  ])('explica la concentración del gasto con presupuesto de bolsillo %i', (budget, action) => {
    const { primary, secondary } = insights({
      expenses: [expense(70), expense(30, '2026-06-01', travel.id)],
      pockets: [{ ...food, budget }, travel],
    })
    expect([primary, ...secondary].find((item) => item?.icon === '🎯')).toMatchObject({
      kind: 'info',
      title: 'Comida concentra el 70% del gasto total',
      action: expect.stringContaining(action),
    })
  })
  it.each([
    [150, 'warning', '+50%'],
    [50, 'positive', '-50%'],
  ])('compara el gasto semanal de %i con la semana previa', (amount, kind, percent) => {
    const result = insights({
      day: 12,
      expenses: [expense(amount, '2026-06-11T12:00:00'), expense(100, '2026-06-04T12:00:00')],
    })
    expect(result.primary).toMatchObject({
      kind,
      title: expect.stringContaining(`(${percent} vs. semana anterior)`),
    })
  })
  it('usa el historial para completar la semana anterior al inicio del mes', () => {
    const result = insights({
      day: 4,
      expenses: [expense(150)],
      history: { '2026-05': month({ expenses: [expense(100, '2026-05-27T12:00:00')] }) },
    })
    expect(result.primary?.title).toContain('(+50% vs. semana anterior)')
  })
  // REVISAR: la semana actual incluye gastos con fecha futura por no acotar la edad a cero.
  it('cuenta un gasto futuro como parte de esta semana', () => {
    const result = insights({
      day: 12,
      expenses: [expense(150, '2026-06-20T12:00:00'), expense(100, '2026-06-04T12:00:00')],
    })
    expect(result.primary?.title).toContain('(+50% vs. semana anterior)')
  })
  it.each([
    [400, 'warning', '+50%'],
    [800, 'positive', '-25%'],
  ])('proyecta el cierre frente al gasto anterior de %i', (previous, kind, percent) => {
    expect(insights({ day: 5, history: historyWithSpending(0, previous) }).primary).toMatchObject({
      kind,
      title: expect.stringContaining(`(${percent} vs. mes pasado)`),
    })
  })
  it.each([
    [500, 'warning', 'superarías'],
    [800, 'positive', 'cerrarías por debajo de'],
  ])(
    'proyecta el cierre frente al presupuesto de %i cuando no hay gasto anterior',
    (budget, kind, text) => {
      const { primary, secondary } = insights({ day: 5, budget })
      const forecast = [primary, ...secondary].find((item) => item?.title.startsWith('Proyección'))
      expect(forecast).toMatchObject({ kind, body: expect.stringContaining(text) })
    }
  )
  it('detecta un gasto medio mayor de fin de semana', () => {
    const result = insights({
      day: 8,
      expenses: [
        expense(100, '2026-06-05T12:00:00'),
        expense(300, '2026-06-06T12:00:00'),
        expense(300, '2026-06-07T12:00:00'),
        expense(100, '2026-06-08T12:00:00'),
      ],
    })
    expect(result.primary).toMatchObject({
      kind: 'info',
      title: 'Gastas 3.0x más los fines de semana',
    })
  })
  it('detecta que el ritmo de gasto aumentó a mitad del mes', () => {
    const result = insights({
      day: 16,
      expenses: [expense(100), expense(300, '2026-06-10T12:00:00')],
    })
    expect(result.primary?.title).toBe('Tu ritmo de gasto aumentó 200% a mitad de mes')
  })
  it('agrupa un hábito sin distinguir mayúsculas y compara con el mes anterior', () => {
    const result = insights({
      day: 4,
      expenses: [
        expense(50, '2026-06-01T12:00:00', food.id, 'Café'),
        expense(50, '2026-06-02T12:00:00', food.id, 'CAFÉ'),
        expense(50, '2026-06-03T12:00:00', food.id, 'café'),
        expense(100, '2026-06-04T12:00:00', food.id, 'pan'),
      ],
      history: {
        '2026-05': month({ expenses: [expense(80, '2026-05-15T12:00:00', food.id, 'café')] }),
      },
    })
    expect(result.primary).toMatchObject({
      kind: 'info',
      title: expect.stringContaining('"café" × 3'),
      body: expect.stringContaining('Mes pasado:'),
      action: expect.stringContaining('60%'),
    })
  })
  it('muestra primero advertencias, después resultados positivos y como máximo dos secundarios', () => {
    const result = insights({
      day: 3,
      budget: 300,
      income: 1000,
      pockets: [{ ...food, budget: 50 }, travel],
      expenses: [expense(200), expense(100, '2026-06-01', travel.id)],
    })
    expect(result.primary?.title).toContain('por encima del ritmo ideal')
    expect(result.secondary.map(({ kind }) => kind)).toEqual(['warning', 'positive'])
  })
})
