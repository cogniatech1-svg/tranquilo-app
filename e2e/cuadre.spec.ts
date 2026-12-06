import { expect, test } from '@playwright/test'
import type { StoredData } from '../lib/types'

test('cuadra la cuenta y conserva deudas y cuadre en modo sin cuenta', async ({
  page,
  baseURL,
}) => {
  const userId = '00000000-0000-4000-8000-000000000005'
  const dataKey = `tranquilo_v1_${userId}`
  const pocket = { id: 'hogar', name: 'Hogar', budget: 50000 }
  const month = { income: 100000, savings: 0, expenses: [], extraIncomes: [], pockets: [pocket] }
  const data: StoredData = {
    countryCode: 'CO',
    monthlyHistory: { '2026-05': month, '2026-06': month, '2026-07': month },
  }
  await page.addInitScript(
    ({ key, data, userId }) => {
      localStorage.setItem('guest_id', userId)
      localStorage.setItem(`hasOnboarded_${userId}`, 'true')
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data))
    },
    { key: dataKey, data, userId }
  )

  let commitmentRequests = 0
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === baseURL) return route.continue()
    if (url.origin !== 'https://tranquilo.invalid') return route.abort()
    if (url.pathname === '/rest/v1/commitments') commitmentRequests++
    const headers = {
      'access-control-allow-origin': baseURL ?? '*',
      'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers':
        route.request().headers()['access-control-request-headers'] ?? '*',
    }
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, headers })
    if (route.request().headers().accept?.includes('application/vnd.pgrst.object+json')) {
      return route.fulfill({
        status: 406,
        headers,
        json: { code: 'PGRST116', message: 'Sin filas' },
      })
    }
    return route.fulfill({ headers, json: [] })
  })

  await page.clock.setFixedTime(new Date('2026-06-15T17:00:00Z'))
  await page.goto('/')
  const budget = page.getByRole('navigation').getByRole('button', { name: 'Presupuesto' })
  await budget.click()
  const section = page.getByRole('region', { name: 'Mi cuenta y lo que debo' })
  const total = page.getByText('Total disponible', { exact: true }).locator('..')
  await expect(total).toContainText('200.000')
  await expect(
    total.locator('xpath=../..').locator('xpath=following-sibling::*[1]')
  ).toHaveAccessibleName('Mi cuenta y lo que debo')
  const addDebt = async (concept: string, amount: string, deducted = false) => {
    await section.getByRole('button', { name: 'Agregar deuda' }).click()
    await section.getByLabel('Concepto').fill(concept)
    await section.getByLabel('Monto', { exact: true }).fill(amount)
    if (deducted)
      await section.getByLabel('¿Ya lo registraste como gasto o inversión?').selectOption('yes')
    await section.getByRole('button', { name: 'Guardar deuda' }).click()
  }
  await addDebt('Arriendo', '25000')
  await expect(
    section.getByText('Disponible real', { exact: true }).locator('xpath=following-sibling::dd')
  ).toContainText('175.000')
  await addDebt('Seguro', '10000', true)
  await expect(section.getByText(/Deberías tener/)).toContainText('210.000')
  await expect(total).toContainText('200.000')
  const compare = async (amount: string, message: RegExp) => {
    await section.getByLabel('¿Cuánto tienes hoy entre cuentas y efectivo?').fill(amount)
    await section.getByRole('button', { name: 'Comparar' }).click()
    await expect(section.getByRole('status')).toHaveText(message)
  }
  await compare('208.000', /2\.000 menos de lo esperado/)
  await compare('212.000', /2\.000 más de lo esperado/)
  await compare('210.000', /^Todo cuadra$/)
  await page.getByRole('button', { name: 'Mes anterior' }).click()
  await expect(section).toHaveCount(0)
  await page.getByRole('button', { name: 'Mes siguiente' }).click()
  await expect(section).toBeVisible()

  // Conserva la vista en junio y simula que junio queda en el futuro.
  const navigation = page.getByRole('navigation')
  await navigation.getByRole('button', { name: 'Movimientos' }).click()
  await page.clock.setFixedTime(new Date('2026-05-31T17:00:00Z'))
  await budget.click()
  await expect(section).toHaveCount(0)
  await page.clock.setFixedTime(new Date('2026-06-15T17:00:00Z'))
  await page.reload()
  await budget.click()
  await expect(section.getByText(/Último cuadre: 15 jun, diferencia.*0/)).toBeVisible()
  await expect(section.getByText(/Arriendo/)).toBeVisible()
  const stored = () =>
    page.evaluate((key) => {
      const history = (JSON.parse(localStorage.getItem(key) ?? '{}') as StoredData).monthlyHistory
      return history?.['2026-06']
    }, dataKey)
  expect(await stored()).toMatchObject({ expenses: [], extraIncomes: [] })

  await section.getByRole('button', { name: 'Editar Arriendo' }).click()
  await section.getByLabel('Fecha límite (opcional)').fill('2026-06-30')
  await section.getByRole('button', { name: 'Guardar deuda' }).click()
  await expect(section.getByText(/Vence el 30 jun/)).toBeVisible()
  const debt = (name: string) => section.getByRole('listitem').filter({ hasText: name })
  await debt('Arriendo').getByRole('button', { name: 'Pagada', exact: true }).click()
  await debt('Arriendo').getByLabel('Bolsillo').selectOption('hogar')
  await debt('Arriendo').getByRole('button', { name: 'Registrar el gasto' }).click()
  await debt('Seguro').getByRole('button', { name: 'Pagada', exact: true }).click()
  await expect(section.getByText(/Seguro/)).toBeHidden()
  await section.getByText('Ver pagadas', { exact: true }).click()
  await expect(debt('Seguro')).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await debt('Seguro').getByRole('button', { name: 'Borrar Seguro' }).click()
  await expect(debt('Seguro')).toHaveCount(0)
  await expect.poll(stored).toMatchObject({
    expenses: [
      { concept: 'Arriendo', amount: 25000, pocketId: 'hogar', date: '2026-06-15T12:00:00.000Z' },
    ],
    extraIncomes: [],
  })
  expect((await stored())?.expenses).toHaveLength(1)
  expect(commitmentRequests).toBe(0)
})
