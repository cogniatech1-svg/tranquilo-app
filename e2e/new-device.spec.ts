import { expect, test } from '@playwright/test'

const userId = '00000000-0000-4000-8000-000000000012'

// Cuenta autenticada en un celular nuevo: sin la marca local de bienvenida y sin datos locales.
for (const scenario of [
  { name: 'con datos en la nube', head: { status: 200, range: '*/10' }, writes: false },
  { name: 'cuando no se puede comprobar', head: { status: 500, range: '' }, writes: false },
  { name: 'nueva y sin datos', head: { status: 200, range: '*/0' }, writes: true },
] as const) {
  test(`la bienvenida en un celular nuevo, cuenta ${scenario.name}`, async ({ page, baseURL }) => {
    const user = {
      id: userId,
      email: 'cuenta@example.invalid',
      app_metadata: {},
      user_metadata: {},
    }
    await page.addInitScript(
      ([key, value]) => {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      },
      [
        'sb-tranquilo-auth-token',
        JSON.stringify({
          user,
          access_token: 'valor-ficticio',
          refresh_token: 'valor-ficticio',
          expires_at: 2200000000,
        }),
      ]
    )

    const writes: string[] = []
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin === baseURL) return route.continue()
      if (url.origin !== 'https://tranquilo.invalid') return route.abort()
      const request = route.request()
      const headers = {
        'access-control-allow-origin': baseURL ?? '*',
        'access-control-allow-methods': 'GET, HEAD, POST, PATCH, DELETE, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
        'access-control-expose-headers': 'content-range',
      }
      const method = request.method()
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (url.pathname === '/auth/v1/user') return route.fulfill({ headers, json: user })
      if (url.pathname === '/rest/v1/monthly_records' && method === 'HEAD') {
        return route.fulfill({
          status: scenario.head.status,
          headers: scenario.head.range
            ? { ...headers, 'content-range': scenario.head.range }
            : headers,
        })
      }
      if (method !== 'GET' && method !== 'HEAD') {
        if (url.pathname.startsWith('/rest/v1/')) writes.push(`${method} ${url.pathname}`)
        return route.fulfill({ status: 204, headers })
      }
      if (request.headers().accept?.includes('application/vnd.pgrst.object+json')) {
        return route.fulfill({
          status: 406,
          headers,
          json: { code: 'PGRST116', message: 'Sin filas' },
        })
      }
      return route.fulfill({ headers, json: [] })
    })

    await page.clock.setFixedTime(new Date('2026-12-18T17:00:00Z'))
    await page.goto('/')
    await page.getByRole('button', { name: 'Continuar sin ingresos' }).click()
    await page.getByRole('button', { name: 'Continuar sin presupuesto' }).click()
    await page.getByRole('button', { name: /Revisar y empezar/ }).click()
    await page.getByRole('button', { name: /Confirmar y empezar/ }).click()

    if (scenario.writes) {
      await expect.poll(() => writes.some((w) => w.includes('/rest/v1/monthly_records'))).toBe(true)
      return
    }

    if (scenario.head.status === 500) {
      await expect(page.getByText('No pudimos revisar tu cuenta')).toBeVisible()
    } else {
      await expect
        .poll(() => page.evaluate((id) => localStorage.getItem(`hasOnboarded_${id}`), userId))
        .toBe('true')
    }
    await page.waitForTimeout(1500)
    expect(writes.filter((w) => /monthly_records|pockets|users|expenses/.test(w))).toEqual([])
  })
}
