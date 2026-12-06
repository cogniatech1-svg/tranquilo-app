import { describe, it, expect, vi } from 'vitest'
import { repairMonthRecord, repairStoredData } from '../dataMigration'
import {
  DEFAULT_POCKETS,
  generateStarterPockets,
  getEmptyPocketsStructure,
  normalizePocketId,
  sanitizeOrphanExpenses,
} from '../dataMigration'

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

describe('sanitizeOrphanExpenses', () => {
  it('conserva los gastos de un bolsillo existente', () => {
    const original = expense('a', 'almuerzo', 18000)
    expect(sanitizeOrphanExpenses([original], pockets)).toEqual([original])
  })

  it('reasigna un gasto huérfano sin cambiar sus demás campos', () => {
    const orphan = expense('a', 'almuerzo', 18000, 'eliminado')
    expect(sanitizeOrphanExpenses([orphan], pockets)).toEqual([
      { ...orphan, pocketId: 'unassigned' },
    ])
  })

  it('acepta unassigned aunque no exista en la lista de bolsillos', () => {
    const unassigned = expense('a', 'almuerzo', 18000, 'unassigned')
    expect(sanitizeOrphanExpenses([unassigned], pockets)).toEqual([unassigned])
  })

  it('conserva los identificadores cuando el mes no tiene bolsillos', () => {
    const originals = [expense('a', 'almuerzo', 18000), expense('b', 'pasaje', 2800, 'viajes')]
    expect(sanitizeOrphanExpenses(originals, [])).toEqual(originals)
  })

  it('no muta la lista ni los gastos de entrada', () => {
    const orphan = Object.freeze(expense('a', 'almuerzo', 18000, 'eliminado'))
    const originals = [orphan]
    Object.freeze(originals)
    expect(sanitizeOrphanExpenses(originals, pockets)[0].pocketId).toBe('unassigned')
    expect(originals).toEqual([expense('a', 'almuerzo', 18000, 'eliminado')])
  })
})

describe('repairMonthRecord — estructura y campos', () => {
  it.each([null, undefined, 'inválido', 42])('retorna un mes vacío para %j', (input) => {
    expect(repairMonthRecord(input)).toEqual({
      income: 0,
      savings: 0,
      pockets: [],
      expenses: [],
      extraIncomes: [],
      manualBudget: undefined,
    })
  })

  it('convierte ingresos y ahorros no numéricos en cero', () => {
    expect(repairMonthRecord({ income: '50000', savings: true })).toMatchObject({
      income: 0,
      savings: 0,
    })
  })

  it('repara bolsillos ausentes o nulos como una lista vacía', () => {
    expect(repairMonthRecord({}).pockets).toEqual([])
    expect(repairMonthRecord({ pockets: null }).pockets).toEqual([])
  })

  // REVISAR: un objeto no iterable falla antes de que la validación pueda sustituirlo por [].
  it('lanza para un objeto de bolsillos que no es iterable', () => {
    expect(() => repairMonthRecord({ pockets: {} })).toThrow(TypeError)
  })

  it('respeta una lista de bolsillos vacía y conserva la categoría del gasto', () => {
    const original = expense('a', 'almuerzo', 18000)
    expect(repairMonthRecord({ pockets: [], expenses: [original] })).toMatchObject({
      pockets: [],
      expenses: [original],
    })
  })

  it.each([
    ['03/12/2026', '2026-12-03'],
    ['03/12/2026T17:00:00.000Z', '2026-12-03T17:00:00.000Z'],
    ['2026-12-03', '2026-12-03'],
    ['2026-12-03T17:00:00.000Z', '2026-12-03T17:00:00.000Z'],
  ])('repara la fecha %s como %s', (date, expected) => {
    const original = { ...expense('a', 'almuerzo', 18000), date }
    expect(repairMonthRecord({ expenses: [original] }).expenses).toEqual([
      { ...original, date: expected },
    ])
  })

  it('genera identificadores distintos para gastos sin id', () => {
    const original = { concept: 'almuerzo', amount: 18000, pocketId: 'p1', date: '2026-12-03' }
    const repaired = repairMonthRecord({ expenses: [original, original] }).expenses
    expect(repaired).toHaveLength(2)
    expect(repaired[0].id).toMatch(/^[0-9a-f-]{36}$/)
    expect(repaired[1].id).toMatch(/^[0-9a-f-]{36}$/)
    expect(repaired[1].id).not.toBe(repaired[0].id)
  })

  it('asigna Sin nombre cuando falta el concepto', () => {
    const original = { ...expense('a', 'almuerzo', 18000), concept: undefined }
    expect(repairMonthRecord({ expenses: [original] }).expenses[0].concept).toBe('Sin nombre')
  })

  // REVISAR: detecta conceptos genéricos o vacíos, pero los conserva aunque el encabezado dice repararlos.
  it.each(['Expense 1', ''])('conserva el concepto genérico %j', (concept) => {
    const original = expense('a', concept, 18000)
    expect(repairMonthRecord({ expenses: [original] }).expenses).toEqual([original])
  })

  it('corrige la fecha de un ingreso extra y conserva los demás campos', () => {
    const extra = { id: 'extra', amount: 30000, concept: 'venta', date: '04/12/2026' }
    expect(repairMonthRecord({ extraIncomes: [extra] }).extraIncomes).toEqual([
      { ...extra, date: '2026-12-04' },
    ])
  })

  it.each([0, 45000])('conserva manualBudget de %i', (manualBudget) => {
    expect(repairMonthRecord({ manualBudget }).manualBudget).toBe(manualBudget)
  })

  it('suma presupuestos sin gastos y conserva los datos del primer bolsillo', () => {
    const first = { id: 'Café', name: 'Café', icon: '☕', budget: 1000 }
    const second = { id: 'cafe', name: 'Red de cafés', icon: '🏠', budget: 2000 }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = repairMonthRecord({ pockets: [first, second] })
      expect(result.pockets).toEqual([{ ...first, id: 'cafe', budget: 3000 }])
      expect(result.expenses).toEqual([])
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('bolsillos con el mismo ID'))
    } finally {
      warn.mockRestore()
    }
  })

  it('combina tres bolsillos y conserva sus gastos sin mutar el historial de entrada', () => {
    const first = Object.freeze({ id: 'Café', name: 'Café', icon: '☕', budget: 1000 })
    const second = Object.freeze({ id: 'cafe', name: 'Red de cafés', budget: 0 })
    const third = Object.freeze({ id: 'CAFÉ', name: 'Otro café', budget: 2000 })
    const expenses = Object.freeze([
      Object.freeze(expense('a', 'tinto', 100, first.id)),
      Object.freeze(expense('b', 'latte', 200, second.id)),
      Object.freeze(expense('c', 'moca', 300, third.id)),
    ])
    const month = Object.freeze({ pockets: Object.freeze([first, second, third]), expenses })
    const monthlyHistory = Object.freeze({ '2026-12': month })
    const data = Object.freeze({ monthlyHistory })

    const repaired = repairStoredData(data)
    expect(repaired.monthlyHistory?.['2026-12']).toMatchObject({
      pockets: [{ ...first, id: 'cafe', budget: 3000 }],
      expenses: expenses.map((original) => ({ ...original, pocketId: 'cafe' })),
    })
    expect(repairStoredData(repaired)).toEqual(repaired)
    expect(repairStoredData(data)).toEqual(repaired)
  })

  it('no duplica el presupuesto cuando el mismo bolsillo viene repetido con el mismo id', () => {
    const pocket = { id: 'hogar', name: 'Hogar', budget: 500 }
    expect(repairMonthRecord({ pockets: [pocket, { ...pocket }] }).pockets).toEqual([pocket])
  })

  it('no duplica el presupuesto cuando solo cambian las mayúsculas del id y el resto es igual', () => {
    const first = { id: 'Hogar', name: 'Hogar', icon: '🏠', budget: 500 }
    const second = { id: 'hogar', name: ' hogar ', icon: '🏠', budget: 500 }
    expect(repairMonthRecord({ pockets: [first, second] }).pockets).toEqual([
      { ...first, id: 'hogar' },
    ])
  })

  it('suma el presupuesto cuando los bolsillos son distintos aunque el id normalizado coincida', () => {
    const first = { id: 'Hogar', name: 'Hogar', budget: 500 }
    const second = { id: 'hogar', name: 'Casa', budget: 500 }
    expect(repairMonthRecord({ pockets: [first, second] }).pockets).toEqual([
      { ...first, id: 'hogar', budget: 1000 },
    ])
  })

  it('conserva el presupuesto en cero cuando los dos bolsillos tienen cero', () => {
    const first = { id: 'Hogar', name: 'Hogar', budget: 0 }
    const second = { id: 'hogar', name: 'Casa', budget: 0 }
    expect(repairMonthRecord({ pockets: [first, second] }).pockets).toEqual([
      { ...first, id: 'hogar' },
    ])
  })
})

describe('repairStoredData — estructura e historial', () => {
  it.each([null, undefined, '', 42, {}])('retorna arreglos e historial vacíos para %j', (input) => {
    expect(repairStoredData(input)).toMatchObject({
      monthlyHistory: {},
      expenses: [],
      extraIncomes: [],
      pockets: [],
    })
  })

  it('repara cada mes y conserva todas las claves del historial', () => {
    const original = { ...expense('a', 'almuerzo', 18000), date: '03/12/2026' }
    const monthlyHistory = {
      '2026-11': { income: 20000, savings: 'inválido' },
      '2026-12': { pockets, income: 'inválido', savings: 7000, expenses: [original] },
    }
    const repaired = repairStoredData({ monthlyHistory }).monthlyHistory
    expect(Object.keys(repaired ?? {})).toEqual(Object.keys(monthlyHistory))
    expect(repaired).toMatchObject({
      '2026-11': { income: 20000, savings: 0 },
      '2026-12': { income: 0, savings: 7000, expenses: [{ ...original, date: '2026-12-03' }] },
    })
  })

  it('conserva el perfil, el país y el modo de privacidad', () => {
    const profile = { name: 'Persona ficticia' }
    expect(repairStoredData({ profile, countryCode: 'MX', isPrivacyMode: true })).toMatchObject({
      profile,
      countryCode: 'MX',
      isPrivacyMode: true,
    })
  })

  it.each([null, undefined, 'inválido', 42])('repara un mes %j y conserva su clave', (month) => {
    const data = { monthlyHistory: { '2026-12': month } }
    expect(repairStoredData(data).monthlyHistory).toEqual({
      '2026-12': repairMonthRecord({}),
    })
  })

  it('repara un mes nulo entre dos meses válidos', () => {
    const first = { income: 20000, pockets }
    const last = { savings: 7000, pockets, expenses: [expense('a', 'almuerzo', 18000)] }
    const monthlyHistory = { '2026-10': first, '2026-11': null, '2026-12': last }
    expect(repairStoredData({ monthlyHistory }).monthlyHistory).toEqual({
      '2026-10': repairMonthRecord(first),
      '2026-11': repairMonthRecord({}),
      '2026-12': repairMonthRecord(last),
    })
  })

  it('conserva las claves de varios meses nulos', () => {
    const monthlyHistory = { '2026-11': null, '2026-12': null }
    expect(repairStoredData({ monthlyHistory }).monthlyHistory).toEqual({
      '2026-11': repairMonthRecord({}),
      '2026-12': repairMonthRecord({}),
    })
  })
})

describe('normalizePocketId', () => {
  it.each([
    ['ÁÉÍÓÚ', 'aeiou'],
    ['Café   y Té', 'cafe-y-te'],
    ['cuota---apartamento', 'cuota-apartamento'],
    ['unassigned', 'unassigned'],
    ['niñez_2026', 'niñez_2026'],
    ['', ''],
  ])('normaliza %j como %j', (input, expected) => {
    expect(normalizePocketId(input)).toBe(expected)
  })
})

describe('getEmptyPocketsStructure', () => {
  it('conserva las categorías y sus datos con presupuesto cero', () => {
    expect(getEmptyPocketsStructure()).toEqual(
      DEFAULT_POCKETS.map((pocket) => ({ ...pocket, budget: 0 }))
    )
  })

  it('entrega copias independientes de los bolsillos', () => {
    const first = getEmptyPocketsStructure()
    first[0].name = 'Otro nombre'
    expect(getEmptyPocketsStructure()[0].name).toBe(DEFAULT_POCKETS[0].name)
  })
})

describe('generateStarterPockets', () => {
  it.each([0, -10000])('devuelve una lista vacía para ingreso %i', (income) => {
    expect(generateStarterPockets(income)).toEqual([])
  })

  it('distribuye 50/30/20 cuando los montos son múltiplos de 1000', () => {
    const starter = generateStarterPockets(100000)
    expect(starter.map(({ id, budget }) => [id, budget])).toEqual([
      ['hogar', 50000],
      ['recreacion', 30000],
      ['reserva', 20000],
    ])
    expect(starter.reduce((total, { budget }) => total + budget, 0)).toBe(100000)
  })

  // REVISAR: redondea hacia abajo, aunque el comentario indica el múltiplo más cercano.
  it('redondea por debajo y deja parte del ingreso sin asignar', () => {
    const starter = generateStarterPockets(107000)
    expect(starter.map(({ budget }) => budget)).toEqual([53000, 32000, 21000])
    expect(starter.reduce((total, { budget }) => total + budget, 0)).toBe(106000)
  })
})
