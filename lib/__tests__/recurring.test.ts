import { describe, expect, it } from 'vitest'
import { dueAutoRules, expectedForMonth, pendingForMonth, type RecurringRule } from '../recurring'
import type { Expense } from '../types'

function rule(overrides: Partial<RecurringRule> = {}): RecurringRule {
  return {
    id: 'arriendo',
    concept: 'Arriendo',
    amount: 500_000,
    pocketId: 'hogar',
    frequency: 'monthly',
    dayOfMonth: 5,
    startMonth: '2024-01',
    active: true,
    ...overrides,
  }
}

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'pago-1',
    concept: 'Arriendo',
    amount: 500_000,
    pocketId: 'hogar',
    date: '2024-04-08',
    ...overrides,
  }
}

describe('expectedForMonth', () => {
  it('devuelve un gasto con los datos de cada regla mensual aplicable', () => {
    expect(expectedForMonth([rule()], '2024-04')).toEqual([
      {
        ruleId: 'arriendo',
        concept: 'Arriendo',
        amount: 500_000,
        pocketId: 'hogar',
        date: '2024-04-05',
      },
    ])
  })

  it('aplica una regla anual cada año en su mes', () => {
    const rules = [rule({ frequency: 'yearly', monthOfYear: 4 })]
    expect(expectedForMonth(rules, '2024-04')).toHaveLength(1)
    expect(expectedForMonth(rules, '2025-04')).toHaveLength(1)
    expect(expectedForMonth(rules, '2024-05')).toEqual([])
  })

  it('incluye los meses límite y descarta los meses fuera del rango', () => {
    const rules = [rule({ startMonth: '2024-03', endMonth: '2024-05' })]
    expect(expectedForMonth(rules, '2024-02')).toEqual([])
    expect(expectedForMonth(rules, '2024-03')).toHaveLength(1)
    expect(expectedForMonth(rules, '2024-05')).toHaveLength(1)
    expect(expectedForMonth(rules, '2024-06')).toEqual([])
  })

  it('ignora las reglas inactivas', () => {
    expect(expectedForMonth([rule({ active: false })], '2024-04')).toEqual([])
  })

  it.each([
    ['2024-04', 31, '2024-04-30'],
    ['2024-02', 29, '2024-02-29'],
    ['2024-02', 30, '2024-02-29'],
    ['2025-02', 29, '2025-02-28'],
    ['1900-02', 29, '1900-02-28'],
    ['2000-02', 29, '2000-02-29'],
    ['2024-05', 31, '2024-05-31'],
  ])('ajusta la fecha de %s para el día %i', (month, dayOfMonth, date) => {
    const rules = [rule({ dayOfMonth, startMonth: '1900-01' })]
    expect(expectedForMonth(rules, month).map((item) => item.date)).toEqual([date])
  })

  it('ordena por fecha y luego por concepto sin distinguir mayúsculas', () => {
    const rules = [
      rule({ concept: 'Abono', dayOfMonth: 10 }),
      rule({ concept: 'ZAPATOS', dayOfMonth: 2 }),
      rule({ concept: 'AGUA', dayOfMonth: 2 }),
      rule({ concept: 'agua', dayOfMonth: 2 }),
      rule({ concept: 'Membresía', dayOfMonth: 2 }),
    ]
    expect(expectedForMonth(rules, '2024-04').map((item) => item.concept)).toEqual([
      'AGUA',
      'agua',
      'Membresía',
      'ZAPATOS',
      'Abono',
    ])
  })

  it.each<[string, Partial<RecurringRule>]>([
    ['monto infinito', { amount: Infinity }],
    ['monto no numérico', { amount: NaN }],
    ['monto cero', { amount: 0 }],
    ['monto negativo', { amount: -1 }],
    ['monto fraccionario', { amount: 1.5 }],
    ['día anterior al 1', { dayOfMonth: 0 }],
    ['día posterior al 31', { dayOfMonth: 32 }],
    ['día fraccionario', { dayOfMonth: 1.5 }],
    ['formato inicial incorrecto', { startMonth: '2024-1' }],
    ['mes inicial fuera del calendario', { startMonth: '2023-13' }],
    ['formato final incorrecto', { endMonth: '2024-4' }],
    ['mes final fuera del calendario', { endMonth: '2024-13' }],
    ['mes final vacío', { endMonth: '' }],
    ['regla anual sin mes', { frequency: 'yearly' }],
    ['mes anual anterior al 1', { frequency: 'yearly', monthOfYear: 0 }],
    ['mes anual posterior al 12', { frequency: 'yearly', monthOfYear: 13 }],
    ['mes anual fraccionario', { frequency: 'yearly', monthOfYear: 4.5 }],
    ['concepto en blanco', { concept: ' \t ' }],
  ])('ignora la regla con %s', (_, overrides) => {
    const rules = [rule({ id: 'inválida', ...overrides }), rule()]
    expect(expectedForMonth(rules, '2024-04').map((item) => item.ruleId)).toEqual(['arriendo'])
  })

  it('devuelve una lista vacía si el mes consultado es inválido', () => {
    expect(expectedForMonth([rule()], '2024-13')).toEqual([])
  })
})

describe('pendingForMonth', () => {
  it.each([
    ['Arriendo', ' arriendo '],
    ['Suscripción Móvil', '  SUSCRIPCION   MOVIL  '],
  ])('reconoce %j y %j como equivalentes', (concept, registeredConcept) => {
    const rules = [rule({ concept })]
    const registered = [expense({ concept: registeredConcept, pocketId: 'otro' })]
    expect(pendingForMonth(rules, '2024-04', registered)).toEqual([])
  })

  it.each<[string, Partial<Expense>]>([
    ['un monto distinto', { amount: 499_999 }],
    ['otro mes', { date: '2024-03-31' }],
    ['otro concepto', { concept: 'Internet' }],
  ])('mantiene el gasto pendiente si el registro tiene %s', (_, overrides) => {
    const rules = [rule()]
    expect(pendingForMonth(rules, '2024-04', [expense(overrides)])).toEqual(
      expectedForMonth(rules, '2024-04')
    )
  })

  it('usa cada registro equivalente una sola vez y cubre primero el esperado más próximo', () => {
    const rules = [rule({ id: 'segundo', dayOfMonth: 20 }), rule({ id: 'primero' })]
    const registered = [expense()]

    expect(pendingForMonth(rules, '2024-04', registered).map((item) => item.ruleId)).toEqual([
      'segundo',
    ])
    expect(pendingForMonth(rules, '2024-04', [...registered, expense({ id: 'pago-2' })])).toEqual(
      []
    )
  })

  it('mantiene intactos los arreglos y objetos de las entradas congeladas', () => {
    const rules = [rule({ id: 'segundo', dayOfMonth: 20 }), rule({ id: 'primero' })]
    const registered = [expense({ concept: ' ARRIENDO ' })]
    rules.forEach((item) => Object.freeze(item))
    registered.forEach((item) => Object.freeze(item))
    Object.freeze(rules)
    Object.freeze(registered)

    expect(expectedForMonth(rules, '2024-04').map((item) => item.ruleId)).toEqual([
      'primero',
      'segundo',
    ])
    expect(pendingForMonth(rules, '2024-04', registered).map((item) => item.ruleId)).toEqual([
      'segundo',
    ])
  })
})

describe('dueAutoRules', () => {
  const automatic = rule({ autoRegister: true })
  const today = '2024-04-08'

  it.each(['2024-04-05', '2024-04-08'])('devuelve la fecha esperada %s cuando ya llegó', (date) => {
    const candidate = { ...automatic, dayOfMonth: Number(date.slice(8)) }
    expect(dueAutoRules([candidate], '2024-04', today, [], new Set())).toEqual([
      expect.objectContaining({ ruleId: automatic.id, date }),
    ])
  })

  it.each([
    ['fecha futura', { dayOfMonth: 9 }],
    ['regla no automática', { autoRegister: undefined }],
    ['regla desactivada', { active: false }],
    ['regla anual fuera de su mes', { frequency: 'yearly', monthOfYear: 5 }],
  ] as const)('omite %s', (_, overrides) => {
    expect(dueAutoRules([{ ...automatic, ...overrides }], '2024-04', today, [], new Set())).toEqual(
      []
    )
  })

  it.each(['2024-03', '2024-05'])('omite el mes %s si no es el actual', (month) => {
    expect(dueAutoRules([automatic], month, today, [], new Set())).toEqual([])
  })

  it('omite tanto un gasto existente como una regla ya procesada cuyo gasto fue borrado', () => {
    expect(dueAutoRules([automatic], '2024-04', today, [expense()], new Set())).toEqual([])
    expect(dueAutoRules([automatic], '2024-04', today, [], new Set(['arriendo:2024-04']))).toEqual(
      []
    )
  })
})
