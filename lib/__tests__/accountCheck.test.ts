import { beforeEach, expect, it, vi } from 'vitest'
import { checkAccountData } from '../accountCheck'

const { from, eq } = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn() }))
vi.mock('../supabase', () => ({ supabase: { from } }))

beforeEach(() => {
  vi.resetAllMocks()
  from.mockReturnValue({ select: () => ({ eq }) })
})

it('avisa que la cuenta ya tiene datos cuando hay meses guardados', async () => {
  eq.mockResolvedValue({ count: 10, error: null })
  await expect(checkAccountData('cuenta')).resolves.toBe('has-data')
  expect(from).toHaveBeenCalledWith('monthly_records')
  expect(eq).toHaveBeenCalledWith('user_id', 'cuenta')
})

it('reconoce una cuenta nueva sin meses', async () => {
  eq.mockResolvedValue({ count: 0, error: null })
  await expect(checkAccountData('cuenta')).resolves.toBe('empty')
})

it('responde "unknown" y no "empty" cuando el servidor falla', async () => {
  eq.mockResolvedValue({ count: null, error: { message: 'sin red' } })
  await expect(checkAccountData('cuenta')).resolves.toBe('unknown')
})

it('responde "unknown" cuando la consulta lanza una excepción', async () => {
  eq.mockRejectedValue(new Error('network'))
  await expect(checkAccountData('cuenta')).resolves.toBe('unknown')
})
