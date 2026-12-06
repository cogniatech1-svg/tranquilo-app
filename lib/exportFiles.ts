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
      ...rows.map((row) =>
        row.map((value, index) =>
          typeof value === 'number' && headers[index] !== 'Día'
            ? { value, format: Number.isInteger(value) ? '#,##0' : '#,##0.00########' }
            : value
        )
      ),
    ],
  }))
  download(await writeExcelFile(sheets).toBlob(), filename)
}
