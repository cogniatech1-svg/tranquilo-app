'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { dueAutoRules, type RecurringRule } from '../recurring'
import type { Expense, ExpensePayload } from '../types'
import { syncRecurring } from '../recurringCloud'

interface Store {
  rules: RecurringRule[]
  changes: Record<string, RecurringRule | null>
}
type Entry = { userId: string; store: Store; autoReady: boolean }
const storageKey = (userId: string) => `tranquilo_recurring_v1_${userId}`
const emptyStore: Store = { rules: [], changes: {} }

export function useRecurring(userId: string | null) {
  const [state, setState] = useState<Entry>()
  const current = useRef<Entry>(undefined)
  const queue = useRef(Promise.resolve())

  const publish = useCallback((entry: Entry, persist = true) => {
    current.current = entry
    setState(entry)
    if (persist) {
      try {
        localStorage.setItem(storageKey(entry.userId), JSON.stringify(entry.store))
      } catch {
        console.warn('[useRecurring] Error guardando reglas locales')
      }
    }
  }, [])

  const sync = useCallback(
    (entry: Entry) => {
      // Una respuesta anterior no debe reemplazar una edición local.
      queue.current = queue.current.then(async () => {
        if (current.current !== entry) return
        const rules = await syncRecurring(entry.userId, entry.store.changes)
        if (current.current !== entry) return
        if (rules) publish({ ...entry, store: { rules, changes: {} }, autoReady: true })
        else if (!entry.autoReady) publish({ ...entry, autoReady: true }, false)
      })
    },
    [publish]
  )

  useEffect(() => {
    if (!userId) return
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      let store = emptyStore
      try {
        const raw = localStorage.getItem(storageKey(userId))
        if (raw) store = JSON.parse(raw) as Store
      } catch {
        console.warn('[useRecurring] Error leyendo reglas locales')
      }
      const entry = { userId, store, autoReady: false }
      publish(entry, false)
      sync(entry)
    })
    return () => {
      active = false
      current.current = undefined
    }
  }, [userId, publish, sync])

  function changeRule(id: string, rule: RecurringRule | null) {
    const entry = current.current
    if (!entry || entry.userId !== userId) return
    const { store } = entry
    const rules = store.rules.filter((existing) => existing.id !== id)
    if (rule) rules.push(rule)
    const next = { ...entry, store: { rules, changes: { ...store.changes, [id]: rule } } }
    publish(next)
    sync(next)
  }

  return {
    ownerId: userId,
    ready: state?.userId === userId,
    autoReady: state?.userId === userId && state.autoReady,
    rules: state && state.userId === userId ? state.store.rules : emptyStore.rules,
    saveRule: (draft: Omit<RecurringRule, 'id'> & { id?: string }) => {
      const id = draft.id ?? uuidv4()
      changeRule(id, { ...draft, id })
    },
    deleteRule: (id: string) => changeRule(id, null),
  }
}

interface AutoRegistration {
  userId: string | null
  ready: boolean
  month: string
  rules: RecurringRule[]
  expenses?: Expense[]
  saveExpense: (payload: ExpensePayload) => void
}

export function useRecurringAuto(options: AutoRegistration) {
  const { userId, ready, month, rules, expenses, saveExpense } = options
  const attempted = useRef(new Set<string>())
  const [notice, setNotice] = useState<{ userId: string; text: string }>()

  useEffect(() => {
    if (!userId || !ready || !rules.some(({ autoRegister }) => autoRegister === true)) return

    let active = true
    const storageKey = 'tranquilo_recurring_auto_v1_' + userId
    const register = () => {
      if (!active) return
      const now = new Date()
      const monthNumber = String(now.getMonth() + 1).padStart(2, '0')
      const day = String(now.getDate()).padStart(2, '0')
      const today = `${now.getFullYear()}-${monthNumber}-${day}`
      const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
      if (!Array.isArray(raw) || raw.some((key) => typeof key !== 'string')) {
        throw new Error('Registro de gastos recurrentes inválido')
      }
      const processed = new Set<string>(raw)
      const concepts: string[] = []

      for (const { ruleId, date, concept, amount, pocketId } of dueAutoRules(
        rules,
        month,
        today,
        expenses ?? [],
        processed
      )) {
        const key = ruleId + ':' + month
        const attemptKey = storageKey + ':' + key
        if (attempted.current.has(attemptKey)) continue
        attempted.current.add(attemptKey)

        try {
          localStorage.setItem(storageKey, JSON.stringify([...processed, key]))
          try {
            saveExpense({ date: date + 'T12:00:00.000Z', concept, amount, pocketId })
          } catch (error) {
            localStorage.setItem(storageKey, JSON.stringify([...processed]))
            throw error
          }
          processed.add(key)
          concepts.push(concept)
        } catch (error) {
          console.warn('[useRecurring] Error registrando un gasto recurrente:', error)
        }
      }

      if (concepts.length) {
        const count = concepts.length
        const label =
          count === 1
            ? 'Se registró 1 gasto recurrente'
            : 'Se registraron ' + count + ' gastos recurrentes'
        setNotice({ userId, text: label + ': ' + concepts.join(', ') })
      }
    }

    // Serializa la reserva entre pestañas que comparten el almacenamiento.
    const registration = navigator.locks
      ? navigator.locks.request(storageKey, register)
      : Promise.resolve().then(register)
    void registration.catch((error) => {
      console.warn('[useRecurring] Error leyendo el registro de gastos recurrentes:', error)
    })
    return () => {
      active = false
    }
  }, [userId, ready, month, rules, expenses, saveExpense])

  return {
    notice: notice?.userId === userId ? notice.text : undefined,
    dismiss: () => setNotice(undefined),
  }
}
