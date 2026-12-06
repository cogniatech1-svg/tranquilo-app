'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { buildExportData, listExportMonths, type ExportSource } from '../lib/exportData'
import { downloadExport, monthName } from '../lib/exportFiles'
import { getCurrentMonth } from '../lib/utils'

export function ExportSheet({ source, onClose }: { source: ExportSource; onClose: () => void }) {
  const currentMonth = getCurrentMonth()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  const busy = status === 'busy'
  const dialog = useRef<HTMLDialogElement>(null)
  const months = [...new Set([currentMonth, ...listExportMonths(source)])].sort().reverse()

  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const period = String(form.get('period'))
    const format = form.get('format') === 'csv' ? 'csv' : 'xlsx'
    setStatus('busy')
    try {
      await downloadExport(buildExportData(source, period), period, format)
      onClose()
    } catch {
      setStatus('failed')
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="export-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      className="fixed inset-x-0 bottom-0 top-auto mx-auto w-full max-w-md rounded-t-3xl bg-white p-6 pb-8 text-slate-900 shadow-xl backdrop:bg-slate-900/40"
    >
      <form onSubmit={submit} className="space-y-4">
        <h2 id="export-title" className="text-xl font-bold">
          Exportar datos
        </h2>
        <label className="block text-sm font-medium">
          Periodo
          <select
            name="period"
            defaultValue={currentMonth}
            disabled={busy}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2"
          >
            {months.map((month) => (
              <option key={month} value={month}>
                {monthName(month)}
              </option>
            ))}
            <option value="all">Todo el historial</option>
          </select>
        </label>
        <label className="block text-sm font-medium">
          Formato
          <select
            name="format"
            disabled={busy}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2"
          >
            <option value="xlsx">Excel ordenado</option>
            <option value="csv">CSV para volver a importar</option>
          </select>
        </label>
        {status === 'failed' && (
          <p role="alert" className="text-sm text-red-700">
            No se pudo preparar la descarga. Intenta de nuevo.
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2">
            Cancelar
          </button>
          <button
            disabled={busy}
            className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            {busy ? 'Preparando…' : 'Descargar'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
