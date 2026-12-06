'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import type { RecurringRule } from '../recurring'
import { syncRecurring } from '../recurringCloud'

interface Store {
  rules: RecurringRule[]
  changes: Record<string, RecurringRule | null>
}
type Entry = { userId: string; store: Store }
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
        if (rules && current.current === entry)
          publish({ userId: entry.userId, store: { rules, changes: {} } })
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
      const entry = { userId, store }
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
    const next = { userId, store: { rules, changes: { ...store.changes, [id]: rule } } }
    publish(next)
    sync(next)
  }

  return {
    ownerId: userId,
    ready: state?.userId === userId,
    rules: state && state.userId === userId ? state.store.rules : emptyStore.rules,
    saveRule: (draft: Omit<RecurringRule, 'id'> & { id?: string }) => {
      const id = draft.id ?? uuidv4()
      changeRule(id, { ...draft, id })
    },
    deleteRule: (id: string) => changeRule(id, null),
  }
}
