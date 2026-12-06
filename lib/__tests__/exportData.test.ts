import { describe, expect, it } from 'vitest'
import { buildExportData, listExportMonths, type ExportSource } from '../exportData'
import { getDefaultMonthRecord } from '../utils'

const current = '2026-06'
const previous = '2026-05'
const empty: ExportSource = { history: {}, payments: [], investments: [], rules: [] }
const source: ExportSource = {
  ...empty,
  history: {
    [previous]: { ...getDefaultMonthRecord(), income: 900 },
    [current]: {
      ...getDefaultMonthRecord(),
      income: 1000,
      pockets: [{ id: 'food', name: 'Mercado', budget: 200 }],
      expenses: [
        { id: '1', date: current + '-02T17:00:00Z', pocketId: 'food', concept: 'Pan', amount: 250 },
      ],
      extraIncomes: [{ id: '2', date: current + '-03', concept: 'Venta', amount: 60 }],
    },
    '2026-08': getDefaultMonthRecord(),
  },
  payments: [current + '-01', '2026-04-03'].map((date, position) => ({
    id: date,
    investmentId: 'i',
    userId: 'u',
    date,
    amount: position === 0 ? 100 : 50,
    createdAt: '',
  })),
  rules: [
    {
      id: 'r',
      concept: 'Internet',
      amount: 140,
      pocketId: 'food',
      frequency: 'monthly',
      dayOfMonth: 10,
      startMonth: '2026-07',
      active: false,
    },
  ],
}

describe('buildExportData', () => {
  it('prepara las seis hojas para un mes y conserva todas las reglas recurrentes', () => {
    const { sheets, csv } = buildExportData(source, current)
    expect(sheets.map(({ name }) => name)).toEqual([
      'Resumen',
      'Gastos',
      'Ingresos',
      'Bolsillos',
      'Inversiones',
      'Recurrentes',
    ])
    expect(sheets.map(({ rows }) => rows)).toEqual([
      [
        [current, 1000, 60, 250, 100, 710],
        ['Totales', 1000, 60, 250, 100, 710],
      ],
      [
        [current],
        [new Date(current + '-02'), 'Mercado', 'Pan', 250],
        ['Subtotal', null, null, 250],
      ],
      [
        [new Date(current + '-01'), 'Base', 'Ingreso base', 1000],
        [new Date(current + '-03'), 'Extra', 'Venta', 60],
      ],
      [[current, 'Mercado', 200, 250, -50]],
      [[new Date(current + '-01'), 'i', '', 100]],
      [['Internet', 140, 'Mercado', 10, 'Mensual', 'No', 'No']],
    ])
    expect(csv.slice(1)).toEqual([
      [current + '-03', 'ingreso', 'Ingresos', 'ingresos', '60', 'Venta'],
      [current + '-02', 'gasto', 'Mercado', 'food', '250', 'Pan'],
    ])
  })

  it('totaliza el historial e incluye un mes que solo tiene pagos', () => {
    expect(listExportMonths(source)).toEqual(['2026-04', previous, current])
    expect(buildExportData(source, 'all').sheets[0].rows).toEqual([
      ['2026-04', 0, 0, 0, 50, -50],
      [previous, 900, 0, 0, 0, 900],
      [current, 1000, 60, 250, 100, 710],
      ['Totales', 1900, 60, 250, 150, 1560],
    ])
  })

  it('omite todas las hojas vacías salvo Resumen', () => {
    const { sheets, csv } = buildExportData(empty, current)
    expect(sheets.map(({ name }) => name)).toEqual(['Resumen'])
    expect(sheets[0].rows).toEqual([['Totales', 0, 0, 0, 0, 0]])
    expect(csv).toEqual([['Fecha', 'Tipo', 'Categoría', 'pocketId', 'Monto', 'Descripción']])
  })
})
