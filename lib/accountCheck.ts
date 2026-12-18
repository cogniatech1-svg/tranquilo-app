import { supabase } from './supabase'

/**
 * ¿La cuenta ya tiene datos en la nube?
 *
 * - 'has-data': ya hay meses guardados. La bienvenida NO debe escribir encima.
 * - 'empty': cuenta nueva, sin meses.
 * - 'unknown': no se pudo comprobar (sin red, error del servidor). Ante la duda, no se escribe.
 */
export type AccountData = 'has-data' | 'empty' | 'unknown'

export async function checkAccountData(userId: string): Promise<AccountData> {
  try {
    const { count, error } = await supabase
      .from('monthly_records')
      .select('month', { count: 'exact', head: true })
      .eq('user_id', userId)
    if (error) throw error
    return (count ?? 0) > 0 ? 'has-data' : 'empty'
  } catch (error) {
    console.warn('[accountCheck] No se pudo comprobar si la cuenta ya tiene datos:', error)
    return 'unknown'
  }
}
