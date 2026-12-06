import type { Debt } from './reconcile'
import { supabase } from './supabase'

export type Commitment =
  | { id: string; kind: 'debt'; data: Debt }
  | { id: 'last-check'; kind: 'check'; data: { date: string; amount: number; difference: number } }

export async function syncCommitments(
  userId: string,
  changes: Record<string, Commitment | null>
): Promise<Commitment[] | null> {
  try {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession()
    if (sessionError) throw sessionError
    if (session?.user.id !== userId || session.user.is_anonymous) return null

    const rows = Object.values(changes).flatMap((item) =>
      item ? [{ ...item, user_id: userId }] : []
    )
    if (rows.length) {
      const { error } = await supabase.from('commitments').upsert(rows)
      if (error) throw error
    }
    const deleted = Object.keys(changes).filter((id) => changes[id] === null)
    if (deleted.length) {
      const { error } = await supabase
        .from('commitments')
        .delete()
        .eq('user_id', userId)
        .in('id', deleted)
      if (error) throw error
    }
    const { data, error } = await supabase
      .from('commitments')
      .select('id,kind,data')
      .eq('user_id', userId)
    if (error) throw error
    return data
  } catch (error) {
    console.warn('[useCommitments] Error sincronizando deudas y cuadres:', error)
    return null
  }
}
