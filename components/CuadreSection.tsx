'use client'

import { useState, type FormEvent } from 'react'
import type { useCommitments } from '../lib/hooks/useCommitments'
import { checkBalance, summarizeBalance, type BalanceCheck, type Debt } from '../lib/reconcile'
import type { ExpensePayload, Pocket } from '../lib/types'
import { parseMoneyInput } from '../lib/moneyInput'
import { parseAmount } from '../lib/utils'
import { Card } from './ui/Card'
import { SectionHeader } from './ui/SectionHeader'

interface Props {
  commitments: ReturnType<typeof useCommitments>
  totalAvailable: number
  totalExpenses: number
  pockets: Pocket[]
  money: (amount: number) => string
  isPrivacyMode: boolean
  onSaveExpense: (payload: ExpensePayload) => void
}

const field = 'block w-full rounded-xl border border-slate-200 bg-white px-3 py-2'
const button = 'rounded-lg px-2 py-1 font-semibold text-teal-800 hover:bg-teal-50'
const shortDate = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' })

export function CuadreSection({
  commitments,
  totalAvailable,
  totalExpenses,
  pockets,
  money,
  isPrivacyMode,
  onSaveExpense,
}: Props) {
  const { debts, lastCheck } = commitments
  const { appBalance, owedNotDeducted, owedDeducted, realAvailable, expectedInAccount } =
    summarizeBalance(totalAvailable, totalExpenses, debts)
  const [editor, setEditor] = useState<string | null>(null)
  const [paymentId, setPaymentId] = useState<string>()
  const [comparison, setComparison] = useState<{ check: BalanceCheck; expected: number }>()
  const [error, setError] = useState('')
  const debt = debts.find(({ id }) => id === editor)
  const amountType = isPrivacyMode ? 'password' : 'text'

  function saveDebt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const concept = String(fields.get('concept')).trim()
    const amount = parseMoneyInput(String(fields.get('amount')))
    if (!concept) return
    if (!amount) {
      setError('Escribe un monto válido, por ejemplo 150.000.')
      return
    }
    setError('')
    commitments.saveDebt({
      id: debt?.id,
      concept,
      amount,
      dueDate: String(fields.get('dueDate')) || undefined,
      deducted: fields.get('deducted') === 'yes',
      paid: debt?.paid ?? false,
    })
    setEditor(null)
  }

  function pay(item: Debt, pocketId?: string) {
    if (pocketId) {
      const date = new Date()
      const today = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12))
      onSaveExpense({
        concept: item.concept,
        amount: item.amount,
        pocketId,
        date: today.toISOString(),
      })
    }
    commitments.saveDebt({ ...item, paid: true })
    setPaymentId(undefined)
  }

  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = String(new FormData(event.currentTarget).get('actual')).trim()
    const parsed = parseAmount(input)
    if (
      !/^(-?\$?\s*)(\d+|\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+)$/.test(input) ||
      (parsed === 0 && !/^[-$\s0.,]+$/.test(input))
    ) {
      setError('Escribe un monto válido.')
      setComparison(undefined)
      return
    }
    const amount = input.startsWith('-') ? -parsed : parsed
    const check = checkBalance(amount, expectedInAccount)
    commitments.saveCheck({ date: new Date().toISOString(), amount, difference: check.difference })
    setError('')
    setComparison({ check, expected: expectedInAccount })
  }

  if (!commitments.ready) return null
  const result = comparison?.expected === expectedInAccount ? comparison.check : undefined
  const difference = result && money(Math.abs(result.difference))

  return (
    <section aria-label="Mi cuenta y lo que debo">
      <SectionHeader>Mi cuenta y lo que debo</SectionHeader>
      <Card className="space-y-4 p-4 text-sm text-slate-700">
        <dl>
          <div>
            <dt>Disponible real</dt>
            <dd
              className={`mb-2 text-2xl font-bold ${realAvailable < 0 ? 'text-red-600' : 'text-slate-900'}`}
            >
              {money(realAvailable)}
            </dd>
          </div>
          <div>
            <dt className="inline">Según tus registros</dt>{' '}
            <dd className="inline font-semibold">{money(appBalance)}</dd>
          </div>
          <div>
            <dt className="inline">Debes (sin descontar)</dt>{' '}
            <dd className="inline font-semibold">{money(owedNotDeducted)}</dd>
          </div>
          {owedDeducted > 0 && (
            <div>
              <dt className="inline">Ya descontado, sin pagar</dt>{' '}
              <dd className="inline font-semibold">{money(owedDeducted)}</dd>
            </div>
          )}
        </dl>

        <div className="flex items-center justify-between border-t border-slate-100 pt-3">
          <h3 className="font-semibold">Lo que debo</h3>
          <button className={button} onClick={() => setEditor('new')}>
            Agregar deuda
          </button>
        </div>
        {(editor === 'new' || debt) && (
          <form key={debt?.id ?? 'new'} onSubmit={saveDebt} className="space-y-2">
            <label className="block">
              Concepto
              <input
                className={field}
                name="concept"
                required
                pattern=".*\S.*"
                defaultValue={debt?.concept}
              />
            </label>
            <label className="block">
              Monto
              <input
                className={field}
                name="amount"
                type={amountType}
                inputMode="numeric"
                required
                defaultValue={debt?.amount}
              />
            </label>
            <label className="block">
              Fecha límite (opcional)
              <input className={field} name="dueDate" type="date" defaultValue={debt?.dueDate} />
            </label>
            <label className="block">
              ¿Ya lo registraste como gasto o inversión?
              <select
                className={field}
                name="deducted"
                aria-describedby="cuadre-deducted-help"
                defaultValue={debt?.deducted ? 'yes' : 'no'}
              >
                <option value="no">No</option>
                <option value="yes">Sí</option>
              </select>
            </label>
            <p id="cuadre-deducted-help">Si dices que no, se resta de tu disponible real</p>
            <button className={button} type="submit">
              Guardar deuda
            </button>
            <button className={button} type="button" onClick={() => setEditor(null)}>
              Cancelar
            </button>
          </form>
        )}
        {[false, true].map((paid) => {
          const list = (
            <ul className="divide-y divide-slate-100">
              {debts
                .filter((item) => item.paid === paid)
                .map((item) => (
                  <li key={item.id} className="py-2">
                    <p className="font-semibold">
                      {item.concept} · {money(item.amount)}
                    </p>
                    {item.dueDate && (
                      <p>Vence el {shortDate.format(new Date(item.dueDate + 'T12:00:00'))}</p>
                    )}
                    <button
                      className={button}
                      aria-label={`Editar ${item.concept}`}
                      onClick={() => setEditor(item.id)}
                    >
                      Editar
                    </button>
                    <button
                      className={button}
                      aria-label={`Borrar ${item.concept}`}
                      onClick={() => {
                        if (!window.confirm(`¿Borrar la deuda «${item.concept}»?`)) return
                        commitments.deleteDebt(item.id)
                        if (debt?.id === item.id) setEditor(null)
                      }}
                    >
                      Borrar
                    </button>
                    {!paid && (
                      <button
                        className={button}
                        onClick={() => {
                          if (item.deducted) pay(item)
                          else setPaymentId(item.id)
                        }}
                      >
                        Pagada
                      </button>
                    )}
                    {!paid && paymentId === item.id && (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault()
                          const id = new FormData(event.currentTarget).get('pocket')
                          if (typeof id === 'string' && pockets.some((pocket) => pocket.id === id))
                            pay(item, id)
                        }}
                      >
                        <label className="block">
                          Bolsillo
                          <select className={field} name="pocket" required defaultValue="">
                            <option value="">Selecciona un bolsillo</option>
                            {pockets.map(({ id, name }) => (
                              <option key={id} value={id}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button className={button} type="submit" disabled={!pockets.length}>
                          Registrar el gasto
                        </button>
                        <button className={button} type="button" onClick={() => pay(item)}>
                          Solo marcar pagada
                        </button>
                        <button
                          className={button}
                          type="button"
                          onClick={() => setPaymentId(undefined)}
                        >
                          Cancelar
                        </button>
                      </form>
                    )}
                  </li>
                ))}
            </ul>
          )
          return paid ? (
            <details key="paid">
              <summary className="cursor-pointer">Ver pagadas</summary>
              {list}
            </details>
          ) : (
            <div key="pending">{list}</div>
          )
        })}

        <form className="space-y-2 border-t border-slate-100 pt-3" onSubmit={compare}>
          <label className="block">
            ¿Cuánto tienes hoy entre cuentas y efectivo?
            <input className={field} name="actual" type={amountType} inputMode="numeric" required />
          </label>
          <p>
            Deberías tener: <strong>{money(expectedInAccount)}</strong>
          </p>
          <button className={button} type="submit">
            Comparar
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        <div role="status">
          {result?.status === 'matches' && 'Todo cuadra'}
          {result?.status === 'missing_expenses' &&
            `Tienes ${difference} menos de lo esperado. Puede haber gastos sin registrar.`}
          {result?.status === 'extra_money' &&
            `Tienes ${difference} más de lo esperado. Puede faltar un ingreso o haber un gasto repetido.`}
        </div>
        {lastCheck && (
          <p>
            Último cuadre: {shortDate.format(new Date(lastCheck.date))}, diferencia{' '}
            {money(lastCheck.difference)}
          </p>
        )}
      </Card>
    </section>
  )
}
