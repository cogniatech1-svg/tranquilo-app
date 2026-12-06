import type { buildExportData } from './exportData'

type ExportData = ReturnType<typeof buildExportData>
export type ExportFormat = 'xlsx' | 'csv'

const columnWidths: Record<string, number> = {
  Concepto: 36,
  Nota: 36,
  Bolsillo: 25,
  Inversión: 25,
  'Pagos de inversión': 23,
  Día: 8,
}

/** "2026-12" → "Diciembre 2026". Cualquier otro texto se devuelve igual. */
export function monthName(value: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value
  const date = new Date(value + '-15T12:00:00Z')
  const month = new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(date)
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${value.slice(0, 4)}`
}

const highlight = { fontWeight: 'bold' as const, backgroundColor: '#CCFBF1' }

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export async function downloadExport(data: ExportData, period: string, format: ExportFormat) {
  const today = new Intl.DateTimeFormat('sv-SE').format(new Date())
  const filename = `tranquilo-${period === 'all' ? `historial-${today}` : period}.${format}`
  if (format === 'csv') {
    const quote = (value: string) => `"${value.replace(/"/g, '""')}"`
    const csv = '\uFEFF' + data.csv.map((row) => row.map(quote).join(',')).join('\r\n')
    download(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename)
    return
  }

  const { default: writeExcelFile } = await import('write-excel-file/browser')
  const sheets = data.sheets.map(({ name, headers, rows }) => ({
    sheet: name,
    columns: headers.map((header) => ({ width: columnWidths[header] ?? 18 })),
    stickyRowsCount: 1,
    dateFormat: 'dd/mm/yyyy',
    data: [
      headers.map((value) => ({
        value,
        fontWeight: 'bold' as const,
        backgroundColor: '#0F766E',
        color: '#FFFFFF',
      })),
      ...rows.map((row) => {
        // Título de mes (una sola celda), subtotales y totales van resaltados.
        const isTitle = row.length === 1
        const strong = isTitle || row[0] === 'Subtotal' || row[0] === 'Totales'
        const cells = isTitle ? headers.map((_, index) => (index === 0 ? row[0] : null)) : row
        return cells.map((raw, index) => {
          const value = typeof raw === 'string' && index === 0 ? monthName(raw) : raw
          const style = strong ? highlight : {}
          if (typeof value === 'number' && headers[index] !== 'Día') {
            const format = Number.isInteger(value) ? '#,##0' : '#,##0.00########'
            return { value, format, ...style }
          }
          if (!strong) return value
          return value === null ? { value: '', ...style } : { value, ...style }
        })
      }),
    ],
  }))
  download(await writeExcelFile(sheets).toBlob(), filename)
}
