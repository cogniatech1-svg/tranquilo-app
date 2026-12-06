import { expect, test } from '@playwright/test'
import type { StoredData } from '../lib/types'

for (const authenticated of [false, true]) {
  test(`guarda y registra recurrentes ${authenticated ? 'sin tabla en Supabase' : 'como invitado'}`, async ({
    page,
    baseURL,
  }) => {
    const userId = '00000000-0000-4000-8000-000000000003'
    const dataKey = `tranquilo_v1_${userId}`
    const month = {
      income: 100000,
      savings: 0,
      expenses: [],
      extraIncomes: [],
      pockets: [{ id: 'hogar', name: 'Hogar', budget: 50000 }],
    }
    const data: StoredData = {
      countryCode: 'CO',
      monthlyHistory: { '2026-05': month, '2026-06': month },
    }
    const entries: Record<string, string> = {
      [dataKey]: JSON.stringify(data),
      [`hasOnboarded_${userId}`]: 'true',
    }
    const user = {
      id: userId,
      email: 'cuenta@example.invalid',
      app_metadata: {},
      user_metadata: {},
    }
    if (authenticated)
      entries['sb-tranquilo-auth-token'] = JSON.stringify({
        user,
        access_token: 'valor-ficticio',
        refresh_token: 'valor-ficticio',
        expires_at: 2200000000,
      })
    else entries.guest_id = userId
    await page.addInitScript((values) => {
      for (const [key, value] of Object.entries(values)) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      }
    }, entries)

    let recurringRequests = 0
    const warnings: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text())
    })
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin === baseURL) return route.continue()
      if (url.origin !== 'https://tranquilo.invalid') return route.abort()
      const headers = {
        'access-control-allow-origin': baseURL ?? '*',
        'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'access-control-allow-headers':
          route.request().headers()['access-control-request-headers'] ?? '*',
      }
      const method = route.request().method()
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (url.pathname === '/rest/v1/recurring_rules') {
        recurringRequests++
        return route.fulfill({
          status: 404,
          headers,
          json: { code: 'PGRST205', message: 'Tabla ausente' },
        })
      }
      if (url.pathname === '/auth/v1/user') return route.fulfill({ headers, json: user })
      if (method !== 'GET') return route.fulfill({ status: 204, headers })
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
    const section = page.getByRole('region', { name: 'Gastos recurrentes' })
    const pending = section.getByRole('region', { name: 'Pendientes del mes' })
    const stored = () =>
      page.evaluate(
        (key) =>
          (JSON.parse(localStorage.getItem(key) ?? '{}') as StoredData).monthlyHistory?.['2026-06']
            ?.expenses,
        dataKey
      )
    const add = async (concept: string, annual = false) => {
      await section.getByRole('button', { name: 'Agregar regla recurrente' }).click()
      await section.getByLabel('Concepto').fill(concept)
      await section.getByLabel('Monto', { exact: true }).fill('2500')
      await section.getByLabel('Bolsillo').selectOption('hogar')
      await section.getByLabel('Día del mes').fill('31')
      if (annual) {
        await section.getByLabel('Frecuencia').selectOption('yearly')
        await section.getByLabel('Mes del año').selectOption('6')
        await section.getByLabel('Mes de inicio').fill('2026-05')
      }
      await section.getByRole('button', { name: 'Guardar regla' }).click()
    }
    await expect(section.getByText('Aún no tienes gastos recurrentes.')).toBeVisible()
    await add('Arriendo')
    await add('Seguro anual', true)
    await add('Suscripción')
    expect(await stored()).toEqual([])
    await page.getByRole('button', { name: 'Mes anterior' }).click()
    await expect(pending).toHaveCount(0)
    await page.getByRole('button', { name: 'Mes siguiente' }).click()
    await pending.getByRole('listitem').filter({ hasText: 'Arriendo' }).getByRole('button').click()
    await expect(pending.getByText(/Arriendo/)).toHaveCount(0)
    await pending.getByRole('button', { name: 'Registrar todos' }).click()
    await expect(pending).toHaveCount(0)
    await expect.poll(stored).toEqual(
      ['Arriendo', 'Seguro anual', 'Suscripción'].map((concept) =>
        expect.objectContaining({
          concept,
          date: '2026-06-15T17:00:00.000Z',
          amount: 2500,
          pocketId: 'hogar',
        })
      )
    )
    await section.getByRole('button', { name: 'Editar Suscripción' }).click()
    await section.getByLabel('Concepto').fill('Internet')
    await section.getByLabel('Activa').uncheck()
    await section.getByRole('button', { name: 'Guardar regla' }).click()
    page.once('dialog', (dialog) => dialog.accept())
    await section.getByRole('button', { name: 'Borrar Arriendo' }).click()
    await page.reload()
    await budget.click()
    await expect(section.getByRole('listitem').filter({ hasText: 'Internet' })).toContainText(
      'Inactiva'
    )
    await expect(section.getByRole('button', { name: 'Editar Arriendo' })).toHaveCount(0)
    await expect(pending).toHaveCount(0)
    expect(await stored()).toHaveLength(3)
    await expect(page.getByText(/Error de sincronización|No se guardaron en la nube/)).toHaveCount(
      0
    )
    if (authenticated) {
      await expect
        .poll(() =>
          warnings.some((warning) => warning.includes('Error sincronizando reglas recurrentes'))
        )
        .toBe(true)
      expect(recurringRequests).toBeGreaterThan(0)
    } else expect(recurringRequests).toBe(0)
  })
}
