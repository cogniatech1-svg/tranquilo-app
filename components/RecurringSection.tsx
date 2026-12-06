'use client'

import { useState, type FormEvent } from 'react'
import type { useRecurring } from '../lib/hooks/useRecurring'
import { pendingForMonth, type ExpectedExpense, type RecurringRule } from '../lib/recurring'
import { parseMoneyInput } from '../lib/moneyInput'
import type { Expense, ExpensePayload, Pocket } from '../lib/types'
import { Card } from './ui/Card'
import { SectionHeader } from './ui/SectionHeader'

interface Props {
  recurring: ReturnType<typeof useRecurring>
  activeMonth: string
  expenses: Expense[]
  pockets: Pocket[]
  money: (amount: number) => string
  onSaveExpense: (payload: ExpensePayload) => void
}

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
const input = 'block w-full rounded-lg border border-slate-200 px-2 py-1'
const action = 'rounded-lg px-2 py-1 font-semibold text-teal-800 hover:bg-teal-50'
const dateLabel = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeZone: 'UTC' })
const monthLabel = new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' })

export function RecurringSection({
  recurring,
  activeMonth,
  expenses,
  pockets,
  money,
  onSaveExpense,
}: Props) {
  const [draft, setDraft] = useState<RecurringRule | 'new' | null>(null)
  const [frequency, setFrequency] = useState<RecurringRule['frequency']>('monthly')
  const [error, setError] = useState('')
  const rule = draft === 'new' ? undefined : (draft ?? undefined)
  const pending = pendingForMonth(recurring.rules, activeMonth, expenses)
  const pocketName = (id: string) =>
    pockets.find((p) => p.id === id)?.name ?? 'Bolsillo no disponible'

  function open(next: RecurringRule | 'new') {
    setFrequency(next === 'new' ? 'monthly' : next.frequency)
    setError('')
    setDraft(next)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const concept = String(fields.get('concept') ?? '').trim()
    const amount = parseMoneyInput(String(fields.get('amount'))) ?? 0
    const dayOfMonth = Number(fields.get('day'))
    const pocketId = String(fields.get('pocket') ?? '')
    const startMonth = String(fields.get('start') ?? '')
    const endMonth = String(fields.get('end') ?? '') || undefined
    const monthOfYear = frequency === 'yearly' ? Number(fields.get('yearlyMonth')) : undefined
    if (
      !concept ||
      !Number.isInteger(amount) ||
      amount <= 0 ||
      !Number.isInteger(dayOfMonth) ||
      dayOfMonth < 1 ||
      dayOfMonth > 31 ||
      (!pockets.some((p) => p.id === pocketId) && pocketId !== rule?.pocketId) ||
      !monthPattern.test(startMonth) ||
      (endMonth && (!monthPattern.test(endMonth) || endMonth < startMonth)) ||
      (monthOfYear !== undefined &&
        (!Number.isInteger(monthOfYear) || monthOfYear < 1 || monthOfYear > 12))
    ) {
      setError('Revisa el concepto, el monto, el bolsillo y las fechas de la regla.')
      return
    }
    recurring.saveRule({
      id: rule?.id,
      concept,
      amount,
      pocketId,
      dayOfMonth,
      frequency,
      monthOfYear,
      startMonth,
      endMonth,
      active: fields.has('active'),
      autoRegister: fields.has('autoRegister'),
    })
    setDraft(null)
  }

  function register(items: ExpectedExpense[]) {
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    for (const { concept, amount, pocketId, date } of items) {
      const expenseDay = date > today ? today : date
      onSaveExpense({
        concept,
        amount,
        pocketId,
        date: new Date(expenseDay + 'T12:00:00').toISOString(),
      })
    }
  }

  if (!recurring.ready) return null
  return (
    <section aria-label="Gastos recurrentes">
      <SectionHeader>Gastos recurrentes</SectionHeader>
      <Card className="space-y-3 p-4 text-sm text-slate-700">
        {pending.length > 0 && (
          <div aria-label="Pendientes del mes" role="region" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Pendientes del mes</h3>
              {pending.length > 1 && (
                <button className={action} onClick={() => register(pending)}>
                  Registrar todos
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-100">
              {pending.map((item) => (
                <li key={item.ruleId} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-semibold">
                      {item.concept} · {money(item.amount)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {pocketName(item.pocketId)} · {dateLabel.format(new Date(item.date))}
                    </p>
                  </div>
                  <button className={action} onClick={() => register([item])}>
                    Registrar
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">Mis recurrentes</h3>
          <button
            className={action}
            aria-label="Agregar regla recurrente"
            onClick={() => open('new')}
          >
            Agregar
          </button>
        </div>
        {recurring.rules.length === 0 && (
          <p className="text-slate-500">Aún no tienes gastos recurrentes.</p>
        )}
        {recurring.rules.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {recurring.rules.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-semibold">
                    {item.concept} · {money(item.amount)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {pocketName(item.pocketId)} ·{' '}
                    {item.frequency === 'monthly' ? 'Mensual' : 'Anual'} ·{' '}
                    {item.active ? 'Activa' : 'Inactiva'}
                  </p>
                </div>
                <div className="flex flex-wrap">
                  <button
                    className={action}
                    aria-label={`Editar ${item.concept}`}
                    onClick={() => open(item)}
                  >
                    Editar
                  </button>
                  <button
                    className={action}
                    aria-label={`Borrar ${item.concept}`}
                    onClick={() => {
                      if (window.confirm(`¿Borrar la regla «${item.concept}»?`)) {
                        recurring.deleteRule(item.id)
                        if (rule?.id === item.id) setDraft(null)
                      }
                    }}
                  >
                    Borrar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {draft && (
          <form
            key={rule?.id ?? 'new'}
            onSubmit={submit}
            className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3"
          >
            <label className="col-span-2">
              Concepto
              <input className={input} name="concept" required defaultValue={rule?.concept} />
            </label>
            <label>
              Monto
              <input
                className={input}
                name="amount"
                type="text"
                inputMode="numeric"
                required
                defaultValue={rule?.amount}
              />
            </label>
            <label>
              Día del mes
              <input
                className={input}
                name="day"
                type="number"
                min="1"
                max="31"
                required
                defaultValue={rule?.dayOfMonth ?? 1}
              />
            </label>
            <label className="col-span-2">
              Bolsillo
              <select className={input} name="pocket" required defaultValue={rule?.pocketId ?? ''}>
                <option value="">Selecciona un bolsillo</option>
                {rule && !pockets.some((p) => p.id === rule.pocketId) && (
                  <option value={rule.pocketId}>Bolsillo no disponible</option>
                )}
                {pockets.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Frecuencia
              <select
                className={input}
                value={frequency}
                onChange={(event) =>
                  setFrequency(event.target.value === 'yearly' ? 'yearly' : 'monthly')
                }
              >
                <option value="monthly">Mensual</option>
                <option value="yearly">Anual</option>
              </select>
            </label>
            {frequency === 'yearly' && (
              <label>
                Mes del año
                <select
                  className={input}
                  name="yearlyMonth"
                  defaultValue={rule?.monthOfYear ?? Number(activeMonth.slice(5))}
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {monthLabel.format(Date.UTC(2026, i, 1))}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Mes de inicio
              <input
                className={input}
                name="start"
                type="month"
                required
                defaultValue={rule?.startMonth ?? activeMonth}
              />
            </label>
            <label>
              Mes de fin (opcional)
              <input className={input} name="end" type="month" defaultValue={rule?.endMonth} />
            </label>
            <label className="col-span-2">
              <input type="checkbox" name="active" defaultChecked={rule?.active ?? true} /> Activa
            </label>
            <label className="col-span-2">
              <input
                type="checkbox"
                role="switch"
                name="autoRegister"
                defaultChecked={rule?.autoRegister ?? false}
                aria-describedby="recurring-auto-help"
              />{' '}
              Registrar automáticamente
            </label>
            <p id="recurring-auto-help" className="col-span-2 text-xs text-slate-500">
              Úsalo solo si el monto es siempre igual
            </p>
            {error && (
              <p className="col-span-2" role="alert">
                {error}
              </p>
            )}
            <button type="button" className={action} onClick={() => setDraft(null)}>
              Cancelar
            </button>
            <button type="submit" className={action}>
              Guardar regla
            </button>
          </form>
        )}
      </Card>
    </section>
  )
}
