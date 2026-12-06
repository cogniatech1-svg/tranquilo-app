import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('descarga Excel desde Inicio y un CSV que Perfil puede volver a leer', async ({
  page,
  baseURL,
}, testInfo) => {
  const guestId = '00000000-0000-4000-8000-000000000010'
  const data = Object.fromEntries(
    ['2026-05-01', '2026-06-01'].map((date) => {
      const expense = { id: date, date, concept: 'Pan', pocketId: 'mercado', amount: 2500 }
      const extra = { id: date + '-extra', date, concept: 'Venta', amount: 5000 }
      return [
        date.slice(0, 7),
        {
          income: 25000,
          savings: 0,
          expenses: [expense],
          extraIncomes: [extra],
          pockets: [{ id: 'mercado', name: 'Mercado', budget: 10000 }],
        },
      ]
    })
  )
  const entries = {
    guest_id: guestId,
    ['hasOnboarded_' + guestId]: 'true',
    ['tranquilo_v1_' + guestId]: JSON.stringify({ monthlyHistory: data, countryCode: 'CO' }),
  }
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
    }
  }, entries)
  await page.route('https://tranquilo.invalid/**', (route) => route.abort())
  await page.clock.setFixedTime(new Date('2026-06-15T17:00:00Z'))
  await page.goto(baseURL ?? '/')

  await page.getByRole('button', { name: 'Menú', exact: true }).click()
  await page.getByRole('button', { name: /Exportar datos$/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Exportar datos' })
  const download = dialog.getByRole('button', { name: 'Descargar', exact: true })
  await expect(dialog.getByLabel('Periodo')).toHaveValue('2026-06')
  await expect(dialog.getByLabel('Formato')).toHaveValue('xlsx')
  const [xlsx] = await Promise.all([page.waitForEvent('download'), download.click()])
  expect(xlsx.suggestedFilename()).toBe('tranquilo-2026-06.xlsx')
  const workbook = testInfo.outputPath(xlsx.suggestedFilename())
  await xlsx.saveAs(workbook)
  expect((await readFile(workbook)).subarray(0, 4).toString('hex')).toBe('504b0304')

  await page.getByRole('navigation').getByRole('button', { name: 'Perfil', exact: true }).click()
  await page.getByText('Datos y Cuenta', { exact: true }).click()
  await page.getByRole('button', { name: 'Descargar CSV', exact: true }).click()
  await dialog.getByLabel('Periodo').selectOption('all')
  await dialog.getByLabel('Formato').selectOption('csv')
  const [csv] = await Promise.all([page.waitForEvent('download'), download.click()])
  expect(csv.suggestedFilename()).toBe('tranquilo-historial-2026-06-15.csv')
  await page.locator('#csv-import-input').setInputFiles(await csv.path())
  await expect(page.getByText('¿Confirmar importación?')).toBeVisible()
  await expect(page.getByText(/2 gastos/)).toBeVisible()
  await expect(page.getByText(/2 ingresos/)).toBeVisible()
  await page.getByRole('button', { name: 'Importar', exact: true }).click()
  await expect(page.getByText(/4 movimientos importados correctamente/)).toBeVisible()
})
