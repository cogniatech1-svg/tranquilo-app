import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MonthRecord, StoredData } from '../types'

const { from, getSession } = vi.hoisted(() => ({
  from: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null } })),
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from, auth: { getSession } }),
}))

const userId = 'invitado-ficticio'
const april = '2026-04'
const may = '2026-05'
const pockets = [{ id: 'comida', name: 'Comida', budget: 30000 }]

function month(key: string): MonthRecord {
  const date = `${key}-03`
  return {
    income: 100000,
    savings: 10000,
    pockets,
    expenses: [{ id: `gasto-${key}`, date, amount: 5000, concept: 'Almuerzo', pocketId: 'comida' }],
    extraIncomes: [{ id: `ingreso-${key}`, date, amount: 15000, concept: 'Venta' }],
  }
}

function sampleData(): StoredData {
  return {
    pockets,
    monthlyHistory: { [april]: month(april), [may]: month(may) },
    conceptMap: { almuerzo: 'comida' },
    learnedCategoryMap: { almuerzo: 'comida' },
  }
}

type DbError = { code: string; message: string }
type Filter = [string, string]
const failure: DbError = { code: 'ERROR_DE_PRUEBA', message: 'Escritura ficticia rechazada' }
const upsert = vi.fn<(table: string, payload: unknown) => Promise<{ error: DbError | null }>>()
const remove =
  vi.fn<
    (
      table: string,
      filters: Filter[],
      exclusion: [string, string, string]
    ) => Promise<{ error: DbError | null }>
  >()

let saveUserData: typeof import('../supabase').saveUserData
let resetSavedSnapshots: typeof import('../supabase').resetSavedSnapshots

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://tranquilo.invalid')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'valor-ficticio')
  ;({ saveUserData, resetSavedSnapshots } = await import('../supabase'))
})

afterAll(() => vi.unstubAllEnvs())

beforeEach(() => {
  resetSavedSnapshots()
  vi.clearAllMocks()
  upsert.mockReset().mockResolvedValue({ error: null })
  remove.mockReset().mockResolvedValue({ error: null })
  from.mockImplementation((table: string) => ({
    upsert: (payload: unknown) => upsert(table, payload),
    delete: () => {
      const filters: Filter[] = []
      const query = {
        eq: (column: string, value: string) => {
          filters.push([column, value])
          return query
        },
        not: (...exclusion: [string, string, string]) => remove(table, filters, exclusion),
      }
      return query
    },
  }))
})

function cloudError(groups: string): string {
  return `No se guardaron en la nube: ${groups}. Siguen guardados en este dispositivo.`
}

describe('saveUserData', () => {
  it('guarda a la persona, bolsillos, meses, gastos e ingresos en las tablas esperadas', async () => {
    await expect(saveUserData(userId, sampleData())).resolves.toBeUndefined()
    expect(upsert.mock.calls.map(([table]) => table)).toEqual([
      'users',
      'pockets',
      'monthly_records',
      'expenses',
      'extra_incomes',
      'monthly_records',
      'expenses',
      'extra_incomes',
      'concept_map',
      'learned_category_map',
    ])
    expect(upsert).toHaveBeenCalledWith(
      'monthly_records',
      expect.objectContaining({
        month: april,
        user_id: userId,
      })
    )
    expect(upsert).toHaveBeenCalledWith('expenses', [
      expect.objectContaining({
        month: april,
        id: `gasto-${april}`,
        pocket_id: 'comida',
        amount: 5000,
      }),
    ])
  })

  it('reporta el fallo de gastos y sigue guardando ingresos y los meses posteriores', async () => {
    upsert.mockImplementation(async (table, payload) => ({
      error:
        table === 'expenses' &&
        Array.isArray(payload) &&
        payload.some(
          (row: unknown) =>
            typeof row === 'object' && row !== null && 'month' in row && row.month === april
        )
          ? failure
          : null,
    }))
    await expect(saveUserData(userId, sampleData())).rejects.toThrow(cloudError('gastos'))
    for (const key of [april, may]) {
      expect(upsert).toHaveBeenCalledWith('extra_incomes', [
        expect.objectContaining({
          month: key,
          id: `ingreso-${key}`,
        }),
      ])
    }
    expect(upsert).toHaveBeenCalledWith('monthly_records', expect.objectContaining({ month: may }))
    expect(upsert).toHaveBeenCalledWith('expenses', [expect.objectContaining({ month: may })])
  })

  it('menciona gastos e ingresos una sola vez aunque ambos fallen en dos meses', async () => {
    upsert.mockImplementation(async (table) => ({
      error: ['expenses', 'extra_incomes'].includes(table) ? failure : null,
    }))
    await expect(saveUserData(userId, sampleData())).rejects.toThrow(cloudError('gastos, ingresos'))
    for (const table of ['expenses', 'extra_incomes']) {
      expect(upsert.mock.calls.filter(([name]) => name === table)).toHaveLength(2)
    }
  })

  it.each([
    ['expenses', 'gastos eliminados', 'id', `(gasto-${april})`],
    ['extra_incomes', 'ingresos eliminados', 'id', `(ingreso-${april})`],
    ['pockets', 'bolsillos eliminados', 'pocket_id', '(comida)'],
  ])('reporta un fallo de borrado en %s', async (table, group, idColumn, currentIds) => {
    remove.mockImplementation(async (name) => ({ error: name === table ? failure : null }))
    await expect(saveUserData(userId, sampleData())).rejects.toThrow(cloudError(group))
    const filters: Filter[] = [['user_id', userId]]
    if (table !== 'pockets') filters.push(['month', april])
    expect(remove).toHaveBeenCalledWith(table, filters, [idColumn, 'in', currentIds])
    expect(upsert).toHaveBeenCalledWith('monthly_records', expect.objectContaining({ month: may }))
  })

  // REVISAR: intenta borrar gastos e ingresos obsoletos aunque haya fallado guardar sus reemplazos.
  it('intenta limpiar gastos e ingresos después de un upsert fallido', async () => {
    upsert.mockImplementation(async (table) => ({
      error: ['expenses', 'extra_incomes'].includes(table) ? failure : null,
    }))
    await expect(saveUserData(userId, sampleData())).rejects.toThrow(cloudError('gastos, ingresos'))
    for (const [table, id] of [
      ['expenses', 'gasto'],
      ['extra_incomes', 'ingreso'],
    ]) {
      expect(remove).toHaveBeenCalledWith(
        table,
        [
          ['user_id', userId],
          ['month', april],
        ],
        ['id', 'in', `(${id}-${april})`]
      )
    }
  })

  it('propaga el error original de monthly_records y detiene el guardado', async () => {
    upsert.mockImplementation(async (table) => ({
      error: table === 'monthly_records' ? failure : null,
    }))
    await expect(saveUserData(userId, sampleData())).rejects.toBe(failure)
    expect(upsert.mock.calls.map(([table]) => table)).toEqual([
      'users',
      'pockets',
      'monthly_records',
    ])
  })

  it.each(['concept_map', 'learned_category_map'])('tolera el fallo del mapa %s', async (table) => {
    upsert.mockImplementation(async (name) => ({ error: name === table ? failure : null }))
    await expect(saveUserData(userId, sampleData())).resolves.toBeUndefined()
    expect(upsert).toHaveBeenCalledWith(table, expect.objectContaining({ user_id: userId }))
  })

  it('omite el borrado de gastos cuando la lista local está vacía', async () => {
    await expect(
      saveUserData(userId, {
        ...sampleData(),
        monthlyHistory: { [april]: { ...month(april), expenses: [] } },
      })
    ).resolves.toBeUndefined()
    expect(from).not.toHaveBeenCalledWith('expenses')
    expect(from).toHaveBeenCalledWith('extra_incomes')
  })

  describe('guarda solo lo que cambió y el mes actual primero', () => {
    const writtenMonths = (table: string) =>
      upsert.mock.calls
        .filter(([name]) => name === table)
        .map(([, payload]) =>
          Array.isArray(payload) ? payload[0].month : (payload as { month: string }).month
        )

    it('no vuelve a subir meses sin cambios', async () => {
      await saveUserData(userId, sampleData())
      upsert.mockClear()
      remove.mockClear()
      await expect(saveUserData(userId, sampleData())).resolves.toBeUndefined()
      expect(upsert.mock.calls.map(([table]) => table)).toEqual(['users'])
      expect(remove).not.toHaveBeenCalled()
    })

    it('sube solo el mes que cambió', async () => {
      await saveUserData(userId, sampleData())
      upsert.mockClear()
      const data = sampleData()
      data.monthlyHistory![may] = {
        ...month(may),
        expenses: [
          ...month(may).expenses,
          {
            id: 'gasto-nuevo',
            date: '2026-05-09',
            amount: 100,
            concept: 'Café',
            pocketId: 'comida',
          },
        ],
      }
      await saveUserData(userId, data)
      expect(writtenMonths('monthly_records')).toEqual([may])
      expect(writtenMonths('expenses')).toEqual([may])
      expect(upsert).toHaveBeenCalledWith(
        'expenses',
        expect.arrayContaining([expect.objectContaining({ id: 'gasto-nuevo' })])
      )
    })

    it('sube primero el mes actual', async () => {
      await saveUserData(userId, { ...sampleData(), currentMonth: may })
      expect(writtenMonths('monthly_records')).toEqual([may, april])
    })

    it('si un mes falla, lo reintenta en el siguiente guardado y no repite los que salieron bien', async () => {
      upsert.mockImplementation(async (table, payload) => ({
        error:
          table === 'expenses' &&
          Array.isArray(payload) &&
          payload.some((row: { month?: string }) => row.month === april)
            ? failure
            : null,
      }))
      await expect(saveUserData(userId, sampleData())).rejects.toThrow(cloudError('gastos'))
      upsert.mockReset().mockResolvedValue({ error: null })
      await expect(saveUserData(userId, sampleData())).resolves.toBeUndefined()
      expect(writtenMonths('monthly_records')).toEqual([april])
    })

    it('no confunde a personas distintas', async () => {
      await saveUserData(userId, sampleData())
      upsert.mockClear()
      await saveUserData('otra-persona', sampleData())
      expect(writtenMonths('monthly_records')).toEqual([april, may])
    })
  })

  it.each(['', '   '])(
    'rechaza un userId vacío o en blanco (%j) antes de usar el cliente',
    async (id) => {
      await expect(saveUserData(id, sampleData())).rejects.toThrow('Invalid userId format')
      expect(from).not.toHaveBeenCalled()
      expect(getSession).not.toHaveBeenCalled()
    }
  )
})
