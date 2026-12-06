import type { RecurringRule } from './recurring'
import { supabase } from './supabase'

export async function syncRecurring(
  userId: string,
  changes: Record<string, RecurringRule | null>
): Promise<RecurringRule[] | null> {
  try {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession()
    if (sessionError) throw sessionError
    if (session?.user.id !== userId || session.user.is_anonymous) return null

    const rows = Object.values(changes).flatMap((rule) =>
      rule ? [{ user_id: userId, id: rule.id, rule }] : []
    )
    if (rows.length) {
      const { error: columnError } = await supabase
        .from('recurring_rules')
        .upsert(rows.map((row) => ({ ...row, auto_register: row.rule.autoRegister ?? false })))
      // El JSON también conserva el valor mientras la columna no esté disponible.
      const error =
        columnError?.code === 'PGRST204' || columnError?.code === '42703'
          ? (await supabase.from('recurring_rules').upsert(rows)).error
          : columnError
      if (error) throw error
    }
    const deleted = Object.keys(changes).filter((id) => changes[id] === null)
    if (deleted.length) {
      const { error } = await supabase
        .from('recurring_rules')
        .delete()
        .eq('user_id', userId)
        .in('id', deleted)
      if (error) throw error
    }
    const { data, error } = await supabase.from('recurring_rules').select().eq('user_id', userId)
    if (error) throw error
    return data.map((row: { rule: RecurringRule; auto_register?: boolean }) =>
      row.rule.autoRegister === undefined && row.auto_register === true
        ? { ...row.rule, autoRegister: true }
        : row.rule
    )
  } catch (error) {
    console.warn('[useRecurring] Error sincronizando reglas recurrentes:', error)
    return null
  }
}
