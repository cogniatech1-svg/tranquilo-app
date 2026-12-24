import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from,
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
  }),
}))

const userId = 'cuenta-ficticia'
const months = ['2026-10', '2026-11', '2026-12']
const writes: string[] = []

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
let inFlight = 0
let maxInFlight = 0
let monthQueries = 0

// Cada consulta tarda un instante, para medir cuántas están "en vuelo" a la vez.
function query(table: string) {
  const filters: Record<string, unknown> = {}
  const builder = {
    select: () => builder,
    upsert: async (payload: unknown) => {
      const rows = Array.isArray(payload) ? payload : [payload]
      writes.push(`${table}:${(rows[0] as { month?: string }).month ?? ''}`)
      return { error: null }
    },
    delete: () => builder,
    not: async () => ({ error: null }),
    eq: (column: string, value: unknown) => {
      filters[column] = value
      return builder
    },
    single: async () => {
      const rows = (tables[table] ?? []).filter((row) => row.user_id === filters.user_id)
      return rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116' } }
    },
    then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => {
      if (filters.month) monthQueries++
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      return new Promise((done) => setTimeout(done, 5))
        .then(() => {
          inFlight--
          const rows = (tables[table] ?? []).filter((row) =>
            Object.entries(filters).every(([column, value]) => row[column] === value)
          )
          return { data: rows, error: null }
        })
        .then(resolve, reject)
    },
  }
  return builder
}

let loadUserData: typeof import('../supabase').loadUserData
let saveUserData: typeof import('../supabase').saveUserData

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://tranquilo.invalid')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'valor-ficticio')
  ;({ loadUserData, saveUserData } = await import('../supabase'))
})
afterAll(() => vi.unstubAllEnvs())

beforeEach(() => {
  inFlight = 0
  maxInFlight = 0
  monthQueries = 0
  writes.length = 0
  tables.users = [{ id: userId, country_code: 'CO' }]
  tables.pockets = []
  tables.monthly_records = months.map((month) => ({
    user_id: userId,
    month,
    income: 100,
    savings: 0,
    pockets_data: JSON.stringify([{ id: 'comida', name: 'Comida', budget: 10 }]),
  }))
  tables.expenses = months.map((month) => ({
    user_id: userId,
    id: `gasto-${month}`,
    month,
    date: `${month}-03`,
    amount: 5,
    concept: 'Almuerzo',
    pocket_id: 'comida',
  }))
  tables.extra_incomes = [
    {
      user_id: userId,
      id: 'ingreso-2026-11',
      month: '2026-11',
      date: '2026-11-04',
      amount: 9,
      concept: 'Venta',
    },
  ]
  tables.concept_map = [{ user_id: userId, data: { almuerzo: 'comida' } }]
  tables.learned_category_map = []
  from.mockImplementation((table: string) => query(table))
})

it('pide los gastos e ingresos de todos los meses a la vez y devuelve lo mismo que antes', async () => {
  const data = await loadUserData(userId)
  expect(monthQueries).toBe(months.length * 2)
  // Las 6 consultas por mes salen juntas, no una tras otra.
  expect(maxInFlight).toBeGreaterThanOrEqual(months.length * 2)
  expect(Object.keys(data?.monthlyHistory ?? {})).toEqual(months)
  expect(data?.monthlyHistory?.['2026-11']?.expenses).toEqual([
    { id: 'gasto-2026-11', date: '2026-11-03', amount: 5, concept: 'Almuerzo', pocketId: 'comida' },
  ])
  expect(data?.monthlyHistory?.['2026-11']?.extraIncomes).toHaveLength(1)
  expect(data?.monthlyHistory?.['2026-10']?.extraIncomes).toEqual([])
  expect(data?.conceptMap).toEqual({ almuerzo: 'comida' })
  expect(data?.learnedCategoryMap).toEqual({})
})

it('tras cargar, guardar lo mismo no vuelve a subir ningún mes', async () => {
  const data = await loadUserData(userId)
  expect(data).not.toBeNull()
  await saveUserData(userId, data!)
  expect(writes.filter((w) => /^(monthly_records|expenses|extra_incomes):/.test(w))).toEqual([])
})

it('responde null y no consulta meses si la persona no existe', async () => {
  tables.users = []
  await expect(loadUserData(userId)).resolves.toBeNull()
  expect(monthQueries).toBe(0)
})
