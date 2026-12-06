import { beforeEach, expect, it, vi } from 'vitest'
import { syncRecurring } from '../recurringCloud'
import type { RecurringRule } from '../recurring'

const { from, getSession, upsert, remove, select } = vi.hoisted(() => ({
  from: vi.fn(),
  getSession: vi.fn(),
  upsert: vi.fn(),
  remove: vi.fn(),
  select: vi.fn(),
}))
vi.mock('../supabase', () => ({ supabase: { auth: { getSession }, from } }))

const userId = 'cuenta-ficticia'
const rule: RecurringRule = {
  id: 'r1',
  concept: 'Arriendo',
  amount: 500,
  pocketId: 'p1',
  frequency: 'monthly',
  dayOfMonth: 1,
  startMonth: '2026-06',
  active: true,
}

beforeEach(() => {
  vi.resetAllMocks()
  getSession.mockResolvedValue({ data: { session: { user: { id: userId } } } })
  from.mockReturnValue({ upsert, delete: () => ({ eq: remove }), select: () => ({ eq: select }) })
  upsert.mockResolvedValue({ error: null })
  remove.mockReturnValue({ in: vi.fn().mockResolvedValue({ error: null }) })
  select.mockResolvedValue({ data: [{ rule }], error: null })
})

it('guarda, borra y devuelve las reglas de la cuenta actual', async () => {
  await expect(syncRecurring(userId, { r1: rule, r2: null })).resolves.toEqual([rule])
  expect(from).toHaveBeenCalledWith('recurring_rules')
  expect(upsert).toHaveBeenCalledWith([
    { user_id: userId, id: rule.id, rule, auto_register: false },
  ])
  expect(remove).toHaveBeenCalledWith('user_id', userId)
  expect(remove.mock.results[0].value.in).toHaveBeenCalledWith('id', ['r2'])
  expect(select).toHaveBeenCalledWith('user_id', userId)
})

it('devuelve null y solo emite una advertencia si falta la tabla', async () => {
  const error = { code: 'PGRST205', message: 'Tabla ausente' }
  upsert.mockResolvedValue({ error })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await expect(syncRecurring(userId, { r1: rule })).resolves.toBeNull()
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('reglas recurrentes'),
      error
    )
    expect(select).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})

it.each([null, { user: { id: 'otra-cuenta' } }, { user: { id: userId, is_anonymous: true } }])(
  'omite la nube sin una sesión válida para la cuenta',
  async (session) => {
    getSession.mockResolvedValue({ data: { session } })
    await expect(syncRecurring(userId, { r1: rule })).resolves.toBeNull()
    expect(from).not.toHaveBeenCalled()
  }
)

it('sincroniza el interruptor y lee la columna de reglas sin el campo JSON', async () => {
  const automatic = { ...rule, autoRegister: true }
  select.mockResolvedValue({ data: [{ rule, auto_register: true }], error: null })

  await expect(syncRecurring(userId, { r1: automatic })).resolves.toEqual([automatic])
  expect(upsert).toHaveBeenCalledWith([
    { user_id: userId, id: rule.id, rule: automatic, auto_register: true },
  ])
})

it('conserva el interruptor en el JSON si la columna aún no existe', async () => {
  const automatic = { ...rule, autoRegister: true }
  upsert.mockResolvedValueOnce({ error: { code: 'PGRST204' } })
  select.mockResolvedValue({ data: [{ rule: automatic }], error: null })

  await expect(syncRecurring(userId, { r1: automatic })).resolves.toEqual([automatic])
  expect(upsert).toHaveBeenNthCalledWith(2, [{ user_id: userId, id: rule.id, rule: automatic }])
})
