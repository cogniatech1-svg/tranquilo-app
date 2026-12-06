import { beforeEach, expect, it, vi } from 'vitest'
import { syncCommitments, type Commitment } from '../commitmentsCloud'

const { from, getSession, upsert, remove, select } = vi.hoisted(() => ({
  from: vi.fn(),
  getSession: vi.fn(),
  upsert: vi.fn(),
  remove: vi.fn(),
  select: vi.fn(),
}))
vi.mock('../supabase', () => ({ supabase: { auth: { getSession }, from } }))

const userId = 'cuenta-ficticia'
const debt: Commitment = {
  id: 'd1',
  kind: 'debt',
  data: { id: 'd1', concept: 'Arriendo', amount: 500, deducted: false, paid: false },
}
const check: Commitment = {
  id: 'last-check',
  kind: 'check',
  data: { date: '2026-12-06T12:00:00.000Z', amount: 1000, difference: 0 },
}

beforeEach(() => {
  vi.resetAllMocks()
  getSession.mockResolvedValue({ data: { session: { user: { id: userId } } } })
  from.mockReturnValue({ upsert, delete: () => ({ eq: remove }), select: () => ({ eq: select }) })
  upsert.mockResolvedValue({ error: null })
  remove.mockReturnValue({ in: vi.fn().mockResolvedValue({ error: null }) })
  select.mockResolvedValue({ data: [debt, check], error: null })
})

it('guarda, borra y lee deudas y cuadres de la cuenta', async () => {
  await expect(
    syncCommitments(userId, { d1: debt, d2: null, 'last-check': check })
  ).resolves.toEqual([debt, check])
  expect(from).toHaveBeenCalledWith('commitments')
  expect(upsert).toHaveBeenCalledWith([
    { ...debt, user_id: userId },
    { ...check, user_id: userId },
  ])
  expect(remove).toHaveBeenCalledWith('user_id', userId)
  expect(remove.mock.results[0].value.in).toHaveBeenCalledWith('id', ['d2'])
  expect(select).toHaveBeenCalledWith('user_id', userId)
})

it('emite una advertencia y permite continuar en local si falta la tabla', async () => {
  const error = { code: 'PGRST205', message: 'Tabla ausente' }
  select.mockResolvedValue({ error })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await expect(syncCommitments(userId, {})).resolves.toBeNull()
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('deudas y cuadres'), error)
  } finally {
    warn.mockRestore()
  }
})

it.each([null, { user: { id: 'otra-cuenta' } }, { user: { id: userId, is_anonymous: true } }])(
  'omite la nube sin una sesión autenticada de la cuenta',
  async (session) => {
    getSession.mockResolvedValue({ data: { session } })
    await expect(syncCommitments(userId, { d1: debt })).resolves.toBeNull()
    expect(from).not.toHaveBeenCalled()
  }
)
