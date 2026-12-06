'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { syncCommitments, type Commitment } from '../commitmentsCloud'
import type { Debt } from '../reconcile'

type Store = { items: Commitment[]; changes: Record<string, Commitment | null> }
type Entry = { userId: string; store: Store }
const storageKey = (userId: string) => `tranquilo_commitments_v1_${userId}`
const emptyStore: Store = { items: [], changes: {} }

export function useCommitments(userId: string | null) {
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
        console.warn('[useCommitments] Error guardando deudas y cuadres locales')
      }
    }
  }, [])

  const sync = useCallback(
    (entry: Entry) => {
      queue.current = queue.current.then(async () => {
        if (current.current !== entry) return
        const items = await syncCommitments(entry.userId, entry.store.changes)
        if (items && current.current === entry) publish({ ...entry, store: { items, changes: {} } })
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
        console.warn('[useCommitments] Error leyendo deudas y cuadres locales')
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

  function change(id: string, item: Commitment | null) {
    const entry = current.current
    if (!entry || entry.userId !== userId) return
    const items = entry.store.items.filter((existing) => existing.id !== id)
    if (item) items.push(item)
    const next = { ...entry, store: { items, changes: { ...entry.store.changes, [id]: item } } }
    publish(next)
    sync(next)
  }

  const items = state?.userId === userId ? state.store.items : emptyStore.items
  return {
    ownerId: userId,
    ready: state?.userId === userId,
    debts: items.flatMap((item) => (item.kind === 'debt' ? [item.data] : [])),
    lastCheck: items.find((item) => item.kind === 'check')?.data,
    saveDebt: (draft: Omit<Debt, 'id'> & { id?: string }) => {
      const id = draft.id ?? uuidv4()
      change(id, { id, kind: 'debt', data: { ...draft, id } })
    },
    deleteDebt: (id: string) => change(id, null),
    saveCheck: (data: Extract<Commitment, { kind: 'check' }>['data']) =>
      change('last-check', { id: 'last-check', kind: 'check', data }),
  }
}
