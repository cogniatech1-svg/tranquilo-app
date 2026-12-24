import { expect, test as base, type Page, type Route } from '@playwright/test'
import type { MonthRecord, StoredData } from '../lib/types'
import type { Investment } from '../lib/types/investment'

const cloudOrigin = 'https://tranquilo.invalid'
const guestId = '00000000-0000-4000-8000-000000000001'
const dataKey = `tranquilo_v1_${guestId}`
const previousMonth = '2026-05'
const currentMonth = '2026-06'
const firstDay = `${currentMonth}-01`
const pockets = [
  { id: 'mercado', name: 'Mercado Familiar', budget: 30000 },
  { id: 'transporte', name: 'Transporte Diario', budget: 20000 },
]

function month(income: number): MonthRecord {
  return { income, savings: 0, expenses: [], extraIncomes: [], pockets }
}

const now = '2026-06-15T17:00:00.000Z'
const investment: Investment = {
  id: '00000000-0000-4000-8000-000000000002',
  userId: guestId,
  name: 'Fondo de prueba',
  type: 'financial',
  startDate: '2026-05-01',
  hasInterest: false,
  createdAt: now,
  updatedAt: now,
}

const test = base.extend<{
  missingCurrentMonth: boolean
  cloud: {
    rejectExpenses: boolean
    dropConnection: boolean
    expenseDelayMs: number
    expenseInFlight: number
    expenseBodies: string[]
    savedExpenseWrites: number
  }
}>({
  missingCurrentMonth: [false, { option: true }],
  storageState: async ({ baseURL, missingCurrentMonth }, provide) => {
    if (!baseURL) throw new Error('Falta la URL local de Playwright')
    const monthlyHistory: Record<string, MonthRecord> = { [previousMonth]: month(200000) }
    if (!missingCurrentMonth) monthlyHistory[currentMonth] = month(100000)
    const data: StoredData = { monthlyHistory, countryCode: 'CO' }

    await provide({
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [
            { name: 'guest_id', value: guestId },
            { name: `hasOnboarded_${guestId}`, value: 'true' },
            { name: dataKey, value: JSON.stringify(data) },
            {
              name: `tranquilo_investments_v1_${guestId}`,
              value: JSON.stringify({ investments: [investment], payments: [] }),
            },
          ],
        },
      ],
    })
  },
  cloud: [
    async ({ page, context, baseURL }, provide) => {
      if (!baseURL) throw new Error('Falta la URL local de Playwright')
      const state = {
        rejectExpenses: false,
        dropConnection: false,
        expenseDelayMs: 0,
        expenseInFlight: 0,
        expenseBodies: [] as string[],
        savedExpenseWrites: 0,
      }
      const blocked: string[] = []
      const local = new URL(baseURL)

      await context.route('**/*', async (route) => {
        if (new URL(route.request().url()).origin === local.origin) {
          await route.continue()
          return
        }
        blocked.push(route.request().url())
        await route.abort()
      })
      await context.routeWebSocket('**/*', async (socket) => {
        const url = new URL(socket.url())
        if (url.protocol === 'ws:' && url.host === local.host) {
          socket.connectToServer()
          return
        }
        blocked.push(socket.url())
        await socket.close()
      })

      async function mockApi(route: Route, auth: boolean) {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== cloudOrigin) {
          await route.fallback()
          return
        }
        const headers = {
          'access-control-allow-origin': local.origin,
          'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          'access-control-allow-headers':
            request.headers()['access-control-request-headers'] ?? '*',
        }
        const method = request.method()
        const writingExpenses = method === 'POST' && url.pathname === '/rest/v1/expenses'
        if (method === 'OPTIONS') {
          await route.fulfill({ status: 204, headers })
        } else if (auth) {
          await route.fulfill({ status: 401, headers, json: { message: 'Sin sesión de prueba' } })
        } else if (method === 'GET') {
          if (request.headers().accept?.includes('application/vnd.pgrst.object+json')) {
            await route.fulfill({
              status: 406,
              headers,
              json: { code: 'PGRST116', message: 'Sin filas' },
            })
          } else {
            await route.fulfill({ headers, json: [] })
          }
        } else if (writingExpenses && state.rejectExpenses) {
          await route.fulfill({
            status: 500,
            headers,
            json: { code: 'XX000', message: 'Fallo simulado' },
          })
        } else {
          if (writingExpenses) {
            state.expenseInFlight++
            state.expenseBodies.push(request.postData() ?? '')
            if (state.expenseDelayMs) await new Promise((r) => setTimeout(r, state.expenseDelayMs))
            state.expenseInFlight--
            if (state.dropConnection) {
              await route.abort('failed')
              return
            }
          }
          await route.fulfill({ status: 204, headers })
          if (writingExpenses) state.savedExpenseWrites++
        }
      }
      await page.route('**/rest/v1/**', (route) => mockApi(route, false))
      await page.route('**/auth/v1/**', (route) => mockApi(route, true))

      await provide(state)
      expect(blocked, 'Solicitudes externas bloqueadas').toEqual([])
    },
    { auto: true },
  ],
})

function tab(page: Page, name: string) {
  return page.getByRole('navigation').getByRole('button', { name, exact: true })
}

async function addExpense(page: Page, concept: string, date?: string) {
  await page.getByRole('button', { name: 'Nuevo movimiento', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Nuevo gasto' })).toBeInViewport()
  await page.getByPlaceholder(/^ej\./).fill(`${concept} 2500`)
  if (date) {
    const dateInput = page.locator('input[type=date]')
    await dateInput.fill(date)
    await expect(dateInput).toHaveValue(date)
  }
  await page.getByRole('button', { name: 'Registrar gasto', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Nuevo gasto' })).not.toBeInViewport()
}

async function savedMonth(page: Page, key = currentMonth): Promise<MonthRecord | undefined> {
  return page.evaluate(
    ({ dataKey, key }) => {
      const data = JSON.parse(localStorage.getItem(dataKey) ?? '{}') as StoredData
      return data.monthlyHistory?.[key]
    },
    { dataKey, key }
  )
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(now))
  await page.goto('/')
  await expect(tab(page, 'Inicio')).toBeVisible()
})

test('encuentra el menú y su control de privacidad por nombre', async ({ page }) => {
  const menu = page.getByRole('button', { name: 'Menú', exact: true })
  await menu.click()
  await page.getByRole('button', { name: 'Ocultar montos', exact: true }).click()
  await menu.click()
  await expect(page.getByRole('button', { name: 'Mostrar montos', exact: true })).toBeVisible()
})

test('registra un gasto con + y lo muestra en Movimientos', async ({ page }) => {
  await addExpense(page, 'Cuaderno')
  await tab(page, 'Movimientos').click()
  await expect(page.getByRole('heading', { name: 'Movimientos' })).toBeVisible()
  await expect(page.getByText('cuaderno', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Editar cuaderno', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Eliminar cuaderno', exact: true })).toBeVisible()
  await expect(page.getByText(/^1 gastos · .*2[.,]500$/)).toBeVisible()
})

test('el primer día seleccionado se conserva en el gasto guardado', async ({ page }) => {
  await addExpense(page, 'Libreta', firstDay)
  await tab(page, 'Movimientos').click()
  await expect(page.getByText('libreta', { exact: true })).toBeVisible()
  await expect(page.getByText(/, 1 de jun$/)).toBeVisible()
  await expect
    .poll(async () => (await savedMonth(page))?.expenses[0]?.date)
    .toBe('2026-06-01T17:00:00.000Z')
})

test('conserva dos compras idénticas del mismo día al recargar', async ({ page }) => {
  await addExpense(page, 'Café')
  await addExpense(page, 'Café')
  await tab(page, 'Movimientos').click()
  await expect(page.getByText('café', { exact: true })).toHaveCount(2)
  await expect.poll(async () => (await savedMonth(page))?.expenses.length).toBe(2)
  const [first, second] = (await savedMonth(page))?.expenses ?? []
  expect(first).toMatchObject({ concept: 'café', amount: 2500, date: now })
  expect(second).toEqual({ ...first, id: second?.id })
  expect(second?.id).not.toBe(first?.id)
  await page.reload()
  await tab(page, 'Movimientos').click()
  await expect(page.getByText('café', { exact: true })).toHaveCount(2)
})

test.describe('mes nuevo', () => {
  test.use({ missingCurrentMonth: true })

  test('hereda los bolsillos antes y después de agregar uno al mes nuevo', async ({ page }) => {
    await tab(page, 'Presupuesto').click()
    await page.getByRole('button', { name: 'Mes anterior' }).click()
    await page.getByRole('button', { name: 'Mes siguiente' }).click()
    for (const { name } of pockets)
      await expect(page.getByText(name, { exact: true })).toBeVisible()
    await expect.poll(async () => (await savedMonth(page))?.pockets).toEqual(pockets)

    await page.getByRole('button', { name: '+ Agregar', exact: true }).click()
    await page.getByPlaceholder('Nombre (ej. Transporte)').fill('Mascotas')
    await page.getByPlaceholder(/^Presupuesto \(ej\./).fill('3000')
    await page.getByRole('button', { name: 'Agregar', exact: true }).click()
    await expect(page.getByText('Mascotas', { exact: true })).toBeVisible()
    await expect
      .poll(async () => (await savedMonth(page))?.pockets)
      .toEqual([...pockets, expect.objectContaining({ name: 'Mascotas', budget: 3000 })])

    await page.reload()
    await tab(page, 'Presupuesto').click()
    for (const name of ['Mercado Familiar', 'Transporte Diario', 'Mascotas']) {
      await expect(page.getByText(name, { exact: true })).toBeVisible()
    }
    await page.getByRole('button', { name: 'Mes anterior' }).click()
    await expect(page.getByText('Mascotas', { exact: true })).toHaveCount(0)
    await expect.poll(async () => (await savedMonth(page, previousMonth))?.pockets).toEqual(pockets)
  })
})

test('un pago de inversión reduce el Total disponible en Presupuesto', async ({ page }) => {
  const available = page.getByText('Total disponible', { exact: true }).locator('..')
  await tab(page, 'Presupuesto').click()
  await expect(available).toHaveText(/300[.,]000$/)
  await tab(page, 'Inversiones').click()
  await expect(page.getByText('Fondo de prueba', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Editar Fondo de prueba', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Eliminar Fondo de prueba', exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: '+ Agregar pago', exact: true }).click()
  await page.getByPlaceholder('Monto', { exact: true }).fill('35000')
  await page.getByPlaceholder('Notas (opcional)', { exact: true }).fill('Aporte inicial')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText('Pagos (1)', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Editar pago del 2026-06-15: Aporte inicial', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Eliminar pago del 2026-06-15: Aporte inicial', exact: true })
  ).toBeVisible()
  await tab(page, 'Presupuesto').click()
  await expect(available).toHaveText(/265[.,]000$/)
})

test('avisa del fallo al guardar gastos y retira el aviso cuando se recupera', async ({
  page,
  cloud,
}) => {
  const banner = page.getByText(/No se guardaron en la nube: gastos\./)
  cloud.rejectExpenses = true
  await addExpense(page, 'Cartulina')
  await expect(banner).toBeVisible()

  await tab(page, 'Movimientos').click()
  cloud.rejectExpenses = false
  await addExpense(page, 'Marcador')
  await expect.poll(() => cloud.savedExpenseWrites).toBeGreaterThan(0)
  await expect(banner).toHaveCount(0)
  await expect(page.getByText('cartulina', { exact: true })).toBeVisible()
  await expect(page.getByText('marcador', { exact: true })).toBeVisible()
})

test('un gasto registrado mientras otro guardado sigue en curso también llega a la nube', async ({
  page,
  cloud,
}) => {
  test.setTimeout(60000)
  cloud.expenseDelayMs = 6000
  await addExpense(page, 'Primero')
  await expect.poll(() => cloud.expenseInFlight, { timeout: 15000 }).toBe(1)
  await addExpense(page, 'Segundo')
  await expect
    .poll(() => cloud.expenseBodies.some((body) => /segundo/i.test(body)), { timeout: 30000 })
    .toBe(true)
})

test('si se corta la conexión al salir, no muestra error y reintenta al volver', async ({
  page,
  cloud,
}) => {
  test.setTimeout(60000)
  await addExpense(page, 'Pasaje')
  await expect.poll(() => cloud.savedExpenseWrites).toBeGreaterThan(0)
  const saved = cloud.savedExpenseWrites
  const setVisibility = (state: 'hidden' | 'visible') =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
  const banner = page.getByText(/Error crítico|Error de sincronización|No se guardaron/)

  // La app sale a segundo plano justo cuando el guardado va a medias y el sistema corta la red.
  cloud.expenseDelayMs = 1500
  await addExpense(page, 'Tinto')
  await expect.poll(() => cloud.expenseInFlight, { timeout: 15000 }).toBeGreaterThan(0)
  await setVisibility('hidden')
  cloud.dropConnection = true
  await expect.poll(() => cloud.expenseInFlight, { timeout: 15000 }).toBe(0)
  await page.waitForTimeout(4000)
  await expect(banner).toHaveCount(0)

  // Al volver, con red, se guarda lo pendiente sin pedir nada a la persona.
  cloud.dropConnection = false
  cloud.expenseDelayMs = 0
  await setVisibility('visible')
  await expect.poll(() => cloud.savedExpenseWrites, { timeout: 15000 }).toBeGreaterThan(saved)
  await expect(banner).toHaveCount(0)
})
