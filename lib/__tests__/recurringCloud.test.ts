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
  expect(upsert).toHaveBeenCalledWith([{ user_id: userId, id: rule.id, rule }])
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
