import { createClient } from '@supabase/supabase-js'
import type { StoredData, MonthRecord, UserProfile } from './types'
import type { Investment, InvestmentPayment } from './types/investment'
import { parseStoredData } from './parseData'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase credentials in .env.local')
}

// flowType: 'implicit' — el token de recuperación va en el hash de la URL
// (#access_token=...) en lugar de requerir un código PKCE verificado en
// localStorage. Esto es esencial para el flujo de recuperación de contraseña
// cuando el enlace del email se abre en un navegador diferente al de la PWA
// (iOS y Android aíslan el localStorage de la PWA del navegador nativo).
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    flowType: 'implicit',
  },
})

// ── Registro de lo que ya está en la nube ─────────────────────────────────────
// Guardar TODOS los meses en cada cambio eran ~50 peticiones seguidas (15-25 s en datos
// móviles) y, como el mes actual se subía al final, un gasto nuevo se perdía si el celular
// congelaba la app a mitad. Ahora se recuerda, por persona, la "firma" de cada parte (mes,
// bolsillos, mapas) que se guardó COMPLETA y sin fallos; solo se vuelve a subir lo que cambió.
// Si una parte falla, no se anota y se reintenta en el siguiente guardado. Vive en memoria: tras
// recargar la app, loadUserData la inicializa con lo que acaba de leer de la nube.
const savedSnapshots = new Map<string, Map<string, string>>()

function snapshotsOf(userId: string): Map<string, string> {
  let snapshots = savedSnapshots.get(userId)
  if (!snapshots) {
    snapshots = new Map()
    savedSnapshots.set(userId, snapshots)
  }
  return snapshots
}

export function monthSignature(record: MonthRecord): string {
  return JSON.stringify([
    record.income,
    record.savings,
    record.manualBudget ?? null,
    record.pockets ?? null,
    record.expenses ?? [],
    record.extraIncomes ?? [],
  ])
}

/** Olvida lo anotado (para las pruebas y al cerrar sesión). */
export function resetSavedSnapshots(): void {
  savedSnapshots.clear()
}

function seedSavedSnapshots(userId: string, data: StoredData): void {
  const snapshots = new Map<string, string>()
  for (const [month, record] of Object.entries(data.monthlyHistory ?? {})) {
    snapshots.set(`month:${month}`, monthSignature(record))
  }
  savedSnapshots.set(userId, snapshots)
}

/**
 * Save user financial data to Supabase (normalized schema)
 * Stores to: users, pockets, monthly_records, expenses, extra_incomes, concept_map, learned_category_map
 * Accepts both authenticated user IDs and guest IDs
 */
export async function saveUserData(userId: string, data: StoredData): Promise<void> {
  // Minimal validation: ensure userId is a non-empty string
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    throw new Error(`Invalid userId format: must be a non-empty string`)
  }

  console.log('[Supabase] 🟢 INICIANDO saveUserData:', {
    userId,
    monthlyHistoryMonths: data.monthlyHistory ? Object.keys(data.monthlyHistory).length : 0,
    monthlyIncome: data.monthlyIncome,
    hasProfile: !!data.profile,
  })

  // Fallos que no cortan el guardado (se siguen guardando los demás datos) pero que el usuario
  // debe conocer: antes solo se anotaban en consola y la app mostraba "Sync" igual.
  const failures: string[] = []

  try {
    // 1. Update or create user record with metadata
    //
    // IMPORTANT: UUID format is NOT a reliable guest indicator — Supabase Auth users also
    // have UUID v4 IDs. Use the active session to distinguish them correctly.
    // getSession() reads from local cache (no network round-trip).
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const isGuest = !session?.user || session.user.id !== userId

    // For guests use a stable placeholder. For auth users, use the real email from the
    // cached session — no extra getUser() network call needed.
    let userEmail: string | null = null
    if (isGuest) {
      userEmail = `guest_${userId.substring(0, 8)}@tranquilo.local`
    } else {
      userEmail = session!.user.email ?? null
    }

    console.log('[Supabase] 🟡 Guardando users record:', { userId, isGuest, hasEmail: !!userEmail })

    const userRecord: Record<string, unknown> = {
      id: userId,
      monthly_income: data.monthlyIncome,
      monthly_savings: data.monthlySavings,
      country_code: data.countryCode,
      is_privacy_mode: data.isPrivacyMode,
    }
    // Only include profile_data when explicitly provided — prevents any of the financial
    // auto-save paths (AUTO-SAVE, VISIBILITY, SAVE-NOW, AUTH-SAVE) from overwriting an
    // existing Supabase profile with null when profileData state hasn't been loaded yet
    // from Supabase (race condition during async initializeApp).
    // The only intentional profile write goes through saveProfileData(), which uses a
    // direct UPDATE and is not affected by this guard.
    if (data.profile !== undefined) {
      userRecord.profile_data = data.profile
    }
    if (userEmail) userRecord.email = userEmail

    let { error: userError } = await supabase.from('users').upsert(userRecord)

    // Condicion de carrera conocida: AUTO-SAVE y AUTH-SAVE (guest→auth) pueden
    // intentar crear la fila de este mismo usuario casi al mismo tiempo. El
    // upsert solo resuelve el conflicto sobre "id" (el default); si la fila aun
    // no existe, Postgres puede lanzar el unique de "email" durante la ventana
    // de escritura concurrente aunque ambas escrituras sean la misma fila. Para
    // cuando esto ocurre la fila ya existe (la creo el otro guardado), asi que
    // reintentar el mismo upsert ahora sí coincide por "id" y actualiza normal.
    if (userError?.code === '23505' && userError.message?.includes('users_email_key')) {
      console.warn(
        '[Supabase] ⚠️ Conflicto de email por guardado concurrente, reintentando upsert...'
      )
      ;({ error: userError } = await supabase.from('users').upsert(userRecord))
    }

    if (userError) {
      console.error(
        `[Supabase] ❌ Error guardando users record: code=${userError.code}, message=${userError.message}`
      )
      throw userError
    }
    console.log('[Supabase] ✅ users record guardado')

    // 2. Save pockets FIRST (so expenses can reference them)
    // Pockets must exist before expenses can be saved (foreign key constraint)
    console.log('[Supabase] 🟡 Guardando pockets:', {
      pocketCount: data.pockets?.length ?? 0,
    })
    const pocketsSignature = JSON.stringify(data.pockets ?? [])
    const snapshots = snapshotsOf(userId)
    if (data.pockets && data.pockets.length > 0 && snapshots.get('pockets') !== pocketsSignature) {
      const pocketFailuresBefore = failures.length
      const { error: pocketError } = await supabase.from('pockets').upsert(
        data.pockets.map((pocket) => ({
          user_id: userId,
          pocket_id: pocket.id,
          name: pocket.name,
          budget: pocket.budget,
          icon: pocket.icon,
        })),
        { onConflict: 'user_id,pocket_id' }
      )

      if (pocketError) {
        console.error('[Supabase] Error saving pockets:', pocketError)
        failures.push('bolsillos')
        // Non-blocking: continue even if pockets fail (they're in localStorage anyway)
      } else {
        console.log('[Supabase] ✅ Pockets guardados exitosamente')
        // Remove pockets that no longer exist in the user's list
        const currentPocketIds = data.pockets.map((p) => p.id)
        const { error: pocketDeleteError } = await supabase
          .from('pockets')
          .delete()
          .eq('user_id', userId)
          .not('pocket_id', 'in', `(${currentPocketIds.join(',')})`)
        if (pocketDeleteError) {
          console.error('[Supabase] Error eliminando bolsillos obsoletos:', pocketDeleteError)
          failures.push('bolsillos eliminados')
        }
      }
      if (failures.length === pocketFailuresBefore) snapshots.set('pockets', pocketsSignature)
    }

    // 3. Save monthly records with their expenses and extra incomes
    console.log('[Supabase] 🟡 Guardando monthly_records:', {
      monthCount: data.monthlyHistory ? Object.keys(data.monthlyHistory).length : 0,
    })
    if (data.monthlyHistory) {
      // El mes actual primero: es donde la persona registra, y si la app se congela a mitad
      // del guardado lo más importante ya quedó en la nube.
      const monthKeys = Object.keys(data.monthlyHistory)
      if (data.currentMonth && monthKeys.includes(data.currentMonth)) {
        monthKeys.splice(monthKeys.indexOf(data.currentMonth), 1)
        monthKeys.unshift(data.currentMonth)
      }
      for (const monthKey of monthKeys) {
        const monthRecord = data.monthlyHistory[monthKey]
        const signature = monthSignature(monthRecord)
        // Sin cambios desde el último guardado completo de este mes: nada que subir.
        if (snapshots.get(`month:${monthKey}`) === signature) continue
        const monthFailuresBefore = failures.length
        // Upsert monthly_records
        if (monthRecord.manualBudget !== undefined && monthRecord.manualBudget !== null) {
          console.log(
            `[Supabase] Saving manual budget for ${monthKey}: ${monthRecord.manualBudget}`
          )
        }
        const monthRecordData: Record<string, unknown> = {
          user_id: userId,
          month: monthKey,
          income: monthRecord.income,
          savings: monthRecord.savings,
          manual_budget: monthRecord.manualBudget ?? null,
          updated_at: new Date().toISOString(),
          // Siempre serializar, incluso '[]': un mes con cero bolsillos es un
          // estado legítimo del usuario y debe distinguirse de null (fila legacy).
          pockets_data: monthRecord.pockets ? JSON.stringify(monthRecord.pockets) : null,
        }

        const { error: monthError } = await supabase
          .from('monthly_records')
          .upsert(monthRecordData, { onConflict: 'user_id,month' })

        if (monthError) {
          console.error(`[Supabase] Error saving monthly record for ${monthKey}:`, monthError)
          if (monthError.message?.includes('manual_budget')) {
            console.error(
              `[Supabase] HINT: The 'manual_budget' column may not exist in the 'monthly_records' table. Please check Supabase schema.`
            )
          }
          throw monthError
        }

        // Upsert expenses first (data is safe even if stale cleanup fails below)
        if (monthRecord.expenses && monthRecord.expenses.length > 0) {
          const { error: expenseError } = await supabase.from('expenses').upsert(
            monthRecord.expenses.map((expense) => ({
              user_id: userId,
              id: expense.id,
              month: monthKey,
              date: expense.date,
              amount: expense.amount,
              concept: expense.concept,
              pocket_id: expense.pocketId,
            })),
            { onConflict: 'id' }
          )

          if (expenseError) {
            console.error(`[Supabase] Gastos de ${monthKey} no guardados:`, expenseError)
            failures.push('gastos')
          }
        }

        // Remove expenses for this month that are no longer in the current list.
        // GUARD: only delete when we have a non-empty local list to compare against.
        // If the local list is empty it may mean the month's data was never loaded
        // into state (e.g. imported externally). Deleting in that case would wipe
        // data that the user never saw — the lesser evil is leaving orphans.
        const currentExpenseIds = monthRecord.expenses?.map((e) => e.id) ?? []
        if (currentExpenseIds.length > 0) {
          const { error: expenseDeleteError } = await supabase
            .from('expenses')
            .delete()
            .eq('user_id', userId)
            .eq('month', monthKey)
            .not('id', 'in', `(${currentExpenseIds.join(',')})`)
          if (expenseDeleteError) {
            console.error(
              `[Supabase] Gastos borrados de ${monthKey} siguen en la nube:`,
              expenseDeleteError
            )
            failures.push('gastos eliminados')
          }
        }
        // When currentExpenseIds is empty: skip deletion to avoid wiping data
        // that wasn't yet loaded into local state.

        // Upsert extra incomes first (data is safe even if stale cleanup fails below)
        if (monthRecord.extraIncomes && monthRecord.extraIncomes.length > 0) {
          const { error: incomeError } = await supabase.from('extra_incomes').upsert(
            monthRecord.extraIncomes.map((income) => ({
              user_id: userId,
              id: income.id,
              month: monthKey,
              date: income.date,
              amount: income.amount,
              concept: income.concept,
            })),
            { onConflict: 'id' }
          )

          if (incomeError) {
            console.error(`[Supabase] Ingresos de ${monthKey} no guardados:`, incomeError)
            failures.push('ingresos')
          }
        }

        // Remove extra incomes for this month that are no longer in the current list.
        // Same guard as for expenses: skip deletion when local list is empty.
        const currentIncomeIds = monthRecord.extraIncomes?.map((i) => i.id) ?? []
        if (currentIncomeIds.length > 0) {
          const { error: incomeDeleteError } = await supabase
            .from('extra_incomes')
            .delete()
            .eq('user_id', userId)
            .eq('month', monthKey)
            .not('id', 'in', `(${currentIncomeIds.join(',')})`)
          if (incomeDeleteError) {
            console.error(
              `[Supabase] Ingresos borrados de ${monthKey} siguen en la nube:`,
              incomeDeleteError
            )
            failures.push('ingresos eliminados')
          }
        }
        // When currentIncomeIds is empty: skip deletion to avoid wiping data
        // that wasn't yet loaded into local state.

        if (failures.length === monthFailuresBefore) snapshots.set(`month:${monthKey}`, signature)
      }
    }

    // 4. Save concept map (optional - continue even if it fails)
    const conceptSignature = JSON.stringify(data.conceptMap ?? {})
    if (
      data.conceptMap &&
      Object.keys(data.conceptMap).length > 0 &&
      snapshots.get('concept') !== conceptSignature
    ) {
      const { error: conceptError } = await supabase.from('concept_map').upsert(
        {
          user_id: userId,
          data: data.conceptMap,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )

      if (conceptError) {
        console.warn('[Supabase] ⚠️ Warning saving concept map (non-blocking):', conceptError)
        // Don't throw - concept map is optional
      } else {
        snapshots.set('concept', conceptSignature)
      }
    }

    // 5. Save learned category map (optional - continue even if it fails)
    const learnedSignature = JSON.stringify(data.learnedCategoryMap ?? {})
    if (
      data.learnedCategoryMap &&
      Object.keys(data.learnedCategoryMap).length > 0 &&
      snapshots.get('learned') !== learnedSignature
    ) {
      const { error: learnedError } = await supabase.from('learned_category_map').upsert(
        {
          user_id: userId,
          data: data.learnedCategoryMap,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )

      if (learnedError) {
        console.warn(
          '[Supabase] ⚠️ Warning saving learned category map (non-blocking):',
          learnedError
        )
        // Don't throw - learned category map is optional
      } else {
        snapshots.set('learned', learnedSignature)
      }
    }
    if (failures.length > 0) {
      throw new Error(
        `No se guardaron en la nube: ${Array.from(new Set(failures)).join(', ')}. Siguen guardados en este dispositivo.`
      )
    }
    console.log('[Supabase] 🟢 ✅ saveUserData completado exitosamente')
  } catch (error) {
    let errorMsg = 'Error desconocido'
    if (error instanceof Error) {
      errorMsg = error.message
    } else if (error && typeof error === 'object') {
      const obj = error as Record<string, unknown>
      if (obj.message) errorMsg = String(obj.message)
      else if (obj.error) errorMsg = String(obj.error)
      else if (obj.hint) errorMsg = String(obj.hint)
      else errorMsg = JSON.stringify(obj).substring(0, 300)
    }
    console.error('[Supabase] ❌ CRÍTICO: Error guardando en Supabase:', errorMsg)
    console.error('[Supabase] Error object:', error)
    // Re-throw so the auto-save can show the real Supabase error in the UI banner
    throw error
  }
}

/**
 * Load user financial data from Supabase (normalized schema)
 * Reconstructs StoredData from normalized tables
 */
export async function loadUserData(userId: string): Promise<StoredData | null> {
  try {
    // 1. Load user metadata
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (userError) {
      if (userError.code === 'PGRST116') {
        return null
      }
      console.error(
        `[Supabase] Error loading user: code=${userError.code}, message=${userError.message}`
      )
      return null
    }

    // 2 y 3. Bolsillos y registros mensuales: consultas independientes, en paralelo.
    const [pocketsResult, monthlyResult] = await Promise.all([
      supabase.from('pockets').select('*').eq('user_id', userId),
      supabase.from('monthly_records').select('*').eq('user_id', userId),
    ])
    const { data: pocketsData, error: pocketsError } = pocketsResult
    const { data: monthlyData, error: monthlyError } = monthlyResult

    if (pocketsError) {
      console.error('[Supabase] Error loading pockets:', pocketsError)
      return null
    }

    if (monthlyError) {
      console.error('[Supabase] Error loading monthly records:', monthlyError)
      return null
    }

    const monthlyHistory: Record<string, MonthRecord> = {}

    // Gastos e ingresos de TODOS los meses, más los dos mapas opcionales, se piden a la vez.
    // Antes eran ~2 consultas seguidas por mes (más de 20 en total), que en datos móviles
    // dejaban la pantalla de carga varios segundos. Se mantiene una consulta por mes (y no una
    // sola) para no chocar con el límite de 1000 filas por consulta de Supabase.
    const loadOptionalMap = async (table: string): Promise<Record<string, string>> => {
      try {
        const { data } = await supabase.from(table).select('*').eq('user_id', userId).single()
        return data ? (data.data ?? data) : {}
      } catch {
        // La tabla puede no existir: es una función opcional.
        return {}
      }
    }
    const [monthResults, conceptMap, learnedCategoryMap] = await Promise.all([
      Promise.all(
        (monthlyData || []).map(async (monthRecord) => {
          const [expensesResult, incomesResult] = await Promise.all([
            supabase
              .from('expenses')
              .select('*')
              .eq('user_id', userId)
              .eq('month', monthRecord.month),
            supabase
              .from('extra_incomes')
              .select('*')
              .eq('user_id', userId)
              .eq('month', monthRecord.month),
          ])
          return { monthRecord, expensesResult, incomesResult }
        })
      ),
      loadOptionalMap('concept_map'),
      loadOptionalMap('learned_category_map'),
    ])

    for (const { monthRecord, expensesResult, incomesResult } of monthResults) {
      const month = monthRecord.month
      const { data: expensesData, error: expenseError } = expensesResult
      const { data: incomesData, error: incomeError } = incomesResult

      if (expenseError) {
        console.error('[Supabase] Error loading expenses:', expenseError)
        continue
      }

      if (incomeError) {
        console.error('[Supabase] Error loading extra incomes:', incomeError)
        continue
      }

      // pockets_data es la fuente per-month. '[]' es un valor explícito y legítimo
      // (el usuario eliminó todos sus bolsillos) y debe respetarse tal cual.
      let monthPockets: typeof pocketsData = []
      if (monthRecord.pockets_data) {
        try {
          monthPockets = JSON.parse(monthRecord.pockets_data)
        } catch (e) {
          console.warn(`[Supabase] Failed to parse pockets_data for month ${month}:`, e)
          monthPockets = []
        }
      }

      // Fallback a la tabla global SOLO para filas legacy (pockets_data = null,
      // guardadas antes de que existiera el guardado per-month). Nunca para '[]'.
      const resolvedPockets =
        monthRecord.pockets_data != null
          ? monthPockets
          : (pocketsData || []).map((p) => ({
              id: p.pocket_id,
              name: p.name,
              budget: p.budget,
              icon: p.icon,
            }))

      monthlyHistory[month] = {
        income: monthRecord.income,
        savings: monthRecord.savings,
        expenses: (expensesData || []).map((e) => ({
          id: e.id,
          date: e.date,
          amount: e.amount,
          concept: e.concept,
          pocketId: e.pocket_id,
        })),
        extraIncomes: (incomesData || []).map((i) => ({
          id: i.id,
          date: i.date,
          amount: i.amount,
          concept: i.concept,
        })),
        pockets: resolvedPockets,
        manualBudget: monthRecord.manual_budget,
      }
    }

    // Reconstruct StoredData
    const storedData: StoredData = {
      monthlyHistory,
      monthlyIncome: userData?.monthly_income || 0,
      monthlySavings: userData?.monthly_savings || 0,
      expenses: [],
      extraIncomes: [],
      pockets: (pocketsData || []).map((p) => ({
        id: p.pocket_id,
        name: p.name,
        budget: p.budget,
        icon: p.icon,
      })),
      conceptMap,
      learnedCategoryMap,
      countryCode: userData?.country_code || 'CO',
      isPrivacyMode: userData?.is_privacy_mode || false,
      currentMonth: undefined,
      profile: userData?.profile_data ?? undefined,
    }

    console.log('[Supabase] 🔵 loadUserData completed:', {
      userId,
      hasProfile: !!storedData.profile,
      profileData: storedData.profile
        ? {
            nombre: storedData.profile.nombre,
            email: storedData.profile.email,
            pais: storedData.profile.pais,
          }
        : null,
      monthsLoaded: Object.keys(monthlyHistory).length,
    })

    const parsed = parseStoredData(storedData)
    // Lo recién leído ES lo que hay en la nube: base para no volver a subirlo sin cambios.
    seedSavedSnapshots(userId, parsed)
    return parsed
  } catch (error) {
    console.error('[Supabase] Failed to load user data:', error)
    return null
  }
}

/**
 * Migrate all guest user data to authenticated user
 * Called when a guest user signs up and authenticates
 * Safely migrates all data without overwriting existing auth user data
 */
export async function migrateGuestDataToAuthenticatedUser(
  guestUserId: string,
  newAuthenticatedUserId: string
): Promise<{ success: boolean; itemsMigrated: number; error?: string }> {
  try {
    console.log('[Supabase] 🟢 Starting guest→auth migration:', {
      guestUserId: guestUserId.substring(0, 8) + '...',
      authenticatedUserId: newAuthenticatedUserId.substring(0, 8) + '...',
    })

    // 1. Check if authenticated user already has data (don't overwrite)
    console.log('[Supabase] 🟡 Checking if auth user already has data...')
    const { data: authUserExpenses, error: checkError } = await supabase
      .from('expenses')
      .select('id', { count: 'exact' })
      .eq('user_id', newAuthenticatedUserId)
      .limit(1)

    if (checkError) {
      const errorMsg = `Failed to check auth user data: ${checkError.message}`
      console.warn('[Supabase] ⚠️', errorMsg)
      return { success: false, itemsMigrated: 0, error: errorMsg }
    }

    if (authUserExpenses && authUserExpenses.length > 0) {
      const warnMsg = 'Auth user already has data, skipping migration (data already exists)'
      console.warn('[Supabase] ⚠️', warnMsg)
      return { success: true, itemsMigrated: 0, error: undefined }
    }

    let totalMigrated = 0
    // Meses del invitado que no se pudieron mover porque la cuenta autenticada
    // ya los tenia. Si queda alguno, la limpieza final NO debe ejecutarse.
    let monthsNotMigrated = 0

    // 2. Migrate users record metadata
    console.log('[Supabase] 🟡 Migrating users record...')
    const { data: guestUserData } = await supabase
      .from('users')
      .select('*')
      .eq('id', guestUserId)
      .single()

    if (guestUserData) {
      // Solo se migran los campos de contenido. Se excluyen de forma deliberada:
      //  - "email": el correo del invitado es "guest_<id>@tranquilo.local" y
      //    pertenece a la fila del invitado. Escribirlo en la fila del usuario
      //    autenticado choca contra el unique "users_email_key" (o le deja un
      //    correo de invitado). El correo correcto es el de la sesion.
      //  - "created_at": pertenece a la fila destino, no a la del invitado.
      //  - "updated_at": esa columna no existe en el esquema real; enviarla
      //    hacia PostgREST devuelve PGRST204 y anula toda esta escritura.
      const migratedFields: Record<string, unknown> = {
        country_code: guestUserData.country_code,
        monthly_income: guestUserData.monthly_income,
        monthly_savings: guestUserData.monthly_savings,
        is_privacy_mode: guestUserData.is_privacy_mode,
        profile_data: guestUserData.profile_data,
      }
      // Nunca sobrescribir con vacio lo que el usuario autenticado ya tenga.
      for (const key of Object.keys(migratedFields)) {
        if (migratedFields[key] === null || migratedFields[key] === undefined) {
          delete migratedFields[key]
        }
      }

      // El correo debe ser el de la sesion autenticada, no el del invitado.
      const {
        data: { session: migrationSession },
      } = await supabase.auth.getSession()
      const authenticatedEmail =
        migrationSession?.user?.id === newAuthenticatedUserId ? migrationSession.user.email : null

      const userMigrationRecord: Record<string, unknown> = {
        id: newAuthenticatedUserId,
        ...migratedFields,
      }
      if (authenticatedEmail) {
        userMigrationRecord.email = authenticatedEmail
      }

      let { error: userUpdateError } = await supabase.from('users').upsert(userMigrationRecord)

      // Misma condicion de carrera documentada en saveUserData (mas abajo en este
      // archivo): un upsert con ON CONFLICT(id) puede chocar contra el unique de
      // "email" si la fila del usuario autenticado aun no existe y otra escritura
      // concurrente (AUTO-SAVE/AUTH-SAVE) esta creandola al mismo tiempo. Mismo
      // fix: reintentar una vez, para cuando la fila ya existe y el upsert
      // coincide por "id".
      if (
        userUpdateError?.code === '23505' &&
        userUpdateError.message?.includes('users_email_key')
      ) {
        console.warn(
          '[Supabase] ⚠️ Conflicto de email por guardado concurrente en migracion, reintentando upsert...'
        )
        ;({ error: userUpdateError } = await supabase.from('users').upsert(userMigrationRecord))
      }

      if (userUpdateError) {
        console.warn(
          '[Supabase] ⚠️ Warning migrating users record (non-blocking):',
          userUpdateError
        )
      } else {
        console.log('[Supabase] ✅ Users record migrated')
      }
    }

    // 3. Migrate expenses (get all, then update user_id)
    console.log('[Supabase] 🟡 Migrating expenses...')
    const { data: guestExpenses, error: getExpensesError } = await supabase
      .from('expenses')
      .select('*')
      .eq('user_id', guestUserId)

    if (getExpensesError) {
      const errorMsg = `Failed to fetch guest expenses: ${getExpensesError.message}`
      console.error('[Supabase]', errorMsg)
      return { success: false, itemsMigrated: totalMigrated, error: errorMsg }
    }

    if (guestExpenses && guestExpenses.length > 0) {
      // Update all expenses at once
      const { error: updateExpensesError } = await supabase
        .from('expenses')
        .update({ user_id: newAuthenticatedUserId })
        .eq('user_id', guestUserId)

      if (updateExpensesError) {
        const errorMsg = `Failed to update expenses: ${updateExpensesError.message}`
        console.error('[Supabase]', errorMsg)
        return { success: false, itemsMigrated: totalMigrated, error: errorMsg }
      }

      totalMigrated += guestExpenses.length
      console.log(`[Supabase] ✅ ${guestExpenses.length} expenses migrated`)
    }

    // 4. Migrate extra_incomes
    console.log('[Supabase] 🟡 Migrating extra incomes...')
    const { data: guestIncomes, error: getIncomesError } = await supabase
      .from('extra_incomes')
      .select('*')
      .eq('user_id', guestUserId)

    if (getIncomesError) {
      const errorMsg = `Failed to fetch guest incomes: ${getIncomesError.message}`
      console.error('[Supabase]', errorMsg)
      return { success: false, itemsMigrated: totalMigrated, error: errorMsg }
    }

    if (guestIncomes && guestIncomes.length > 0) {
      const { error: updateIncomesError } = await supabase
        .from('extra_incomes')
        .update({ user_id: newAuthenticatedUserId })
        .eq('user_id', guestUserId)

      if (updateIncomesError) {
        const errorMsg = `Failed to update extra incomes: ${updateIncomesError.message}`
        console.error('[Supabase]', errorMsg)
        return { success: false, itemsMigrated: totalMigrated, error: errorMsg }
      }

      totalMigrated += guestIncomes.length
      console.log(`[Supabase] ✅ ${guestIncomes.length} extra incomes migrated`)
    }

    // 5. Migrate monthly_records
    console.log('[Supabase] 🟡 Migrating monthly records...')
    const { data: guestMonths, error: getMonthsError } = await supabase
      .from('monthly_records')
      .select('*')
      .eq('user_id', guestUserId)

    if (getMonthsError) {
      const errorMsg = `Failed to fetch guest monthly records: ${getMonthsError.message}`
      console.error('[Supabase]', errorMsg)
      return { success: false, itemsMigrated: totalMigrated, error: errorMsg }
    }

    if (guestMonths && guestMonths.length > 0) {
      // monthly_records tiene un unique (user_id, month). Si la cuenta
      // autenticada ya registro alguno de esos meses, reapuntar en bloque
      // falla con 23505 (monthly_records_user_id_month_key) y aborta toda la
      // migracion. Se mueven unicamente los meses que la cuenta autenticada
      // todavia no tiene; los demas se conservan bajo el id invitado.
      const { data: authExistingMonths } = await supabase
        .from('monthly_records')
        .select('month')
        .eq('user_id', newAuthenticatedUserId)

      const takenMonths = new Set((authExistingMonths || []).map((m) => m.month))
      const movableMonths = guestMonths.filter((m) => !takenMonths.has(m.month))
      monthsNotMigrated = guestMonths.length - movableMonths.length

      if (movableMonths.length > 0) {
        const { error: updateMonthsError } = await supabase
          .from('monthly_records')
          .update({ user_id: newAuthenticatedUserId })
          .eq('user_id', guestUserId)
          .in(
            'month',
            movableMonths.map((m) => m.month)
          )

        if (updateMonthsError) {
          const errorMsg = `Failed to update monthly records: ${updateMonthsError.message}`
          console.error('[Supabase]', errorMsg)
          return { success: false, itemsMigrated: totalMigrated, error: errorMsg }
        }

        totalMigrated += movableMonths.length
        console.log(`[Supabase] ✅ ${movableMonths.length} monthly records migrated`)
      }

      if (monthsNotMigrated > 0) {
        console.warn(
          `[Supabase] ⚠️ ${monthsNotMigrated} mes(es) del invitado no se movieron porque la cuenta autenticada ya los tiene. Se conservan bajo el id invitado y NO se borran.`
        )
      }
    }

    // 6. Migrate concept_map
    console.log('[Supabase] 🟡 Migrating concept map...')
    const { data: conceptMap } = await supabase
      .from('concept_map')
      .select('*')
      .eq('user_id', guestUserId)
      .single()

    if (conceptMap) {
      const { error: updateConceptError } = await supabase
        .from('concept_map')
        .update({ user_id: newAuthenticatedUserId })
        .eq('user_id', guestUserId)

      if (updateConceptError) {
        console.warn(
          '[Supabase] ⚠️ Warning migrating concept map (non-blocking):',
          updateConceptError
        )
      } else {
        console.log('[Supabase] ✅ Concept map migrated')
      }
    }

    // 7. Migrate learned_category_map
    console.log('[Supabase] 🟡 Migrating learned category map...')
    const { data: learnedMap } = await supabase
      .from('learned_category_map')
      .select('*')
      .eq('user_id', guestUserId)
      .single()

    if (learnedMap) {
      const { error: updateLearnedError } = await supabase
        .from('learned_category_map')
        .update({ user_id: newAuthenticatedUserId })
        .eq('user_id', guestUserId)

      if (updateLearnedError) {
        console.warn(
          '[Supabase] ⚠️ Warning migrating learned category map (non-blocking):',
          updateLearnedError
        )
      } else {
        console.log('[Supabase] ✅ Learned category map migrated')
      }
    }

    // 8. Validate migration before cleanup: confirm auth user actually received the data
    console.log('[Supabase] 🟡 Validando migración antes de limpiar datos del guest...')
    const { data: authMonths } = await supabase
      .from('monthly_records')
      .select('month', { count: 'exact' })
      .eq('user_id', newAuthenticatedUserId)

    const authHasData = (authMonths && authMonths.length > 0) || totalMigrated === 0

    if (!authHasData) {
      console.warn(
        '[Supabase] ⚠️ Validation failed: auth user has no monthly_records after migration. Aborting cleanup to preserve guest data.'
      )
      return {
        success: false,
        itemsMigrated: totalMigrated,
        error: 'Post-migration validation failed',
      }
    }

    // 9. DELETE guest data only after validation passes
    // Guarda adicional: si quedo algun mes sin migrar (porque la cuenta
    // autenticada ya lo tenia), esos registros siguen siendo los unicos
    // ejemplares bajo el id invitado. Borrarlos seria perdida de datos.
    if (monthsNotMigrated > 0) {
      console.warn(
        `[Supabase] ⚠️ Se omite la limpieza de datos del invitado: ${monthsNotMigrated} mes(es) quedaron sin migrar y se conservan.`
      )
      console.log('[Supabase] 🟢 ✅ Guest→auth migration complete (sin limpieza):', {
        itemsMigrated: totalMigrated,
        monthsNotMigrated,
      })
      return { success: true, itemsMigrated: totalMigrated }
    }

    console.log('[Supabase] 🟡 Limpiando datos del guest (después de validación)...')
    try {
      await supabase.from('expenses').delete().eq('user_id', guestUserId)
      await supabase.from('extra_incomes').delete().eq('user_id', guestUserId)
      await supabase.from('monthly_records').delete().eq('user_id', guestUserId)
      await supabase.from('concept_map').delete().eq('user_id', guestUserId)
      await supabase.from('learned_category_map').delete().eq('user_id', guestUserId)
      await supabase.from('users').delete().eq('id', guestUserId)
      console.log('[Supabase] ✅ Datos del guest eliminados exitosamente')
    } catch (cleanupError) {
      console.warn(
        '[Supabase] ⚠️ Warning al limpiar datos del guest (no bloqueante):',
        cleanupError
      )
      // Non-blocking: orphaned guest records are harmless
    }

    console.log('[Supabase] 🟢 ✅ Guest→auth migration complete:', {
      itemsMigrated: totalMigrated,
    })

    return { success: true, itemsMigrated: totalMigrated }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error)
    console.error('[Supabase] ❌ Migration failed:', errorMsg)
    return { success: false, itemsMigrated: 0, error: errorMsg }
  }
}

/**
 * Save only the user profile — does NOT touch expenses, incomes, or any other table.
 * Profile is stored as JSON in profile_data column (backward compatible)
 */
export async function saveProfileData(userId: string, profile: UserProfile): Promise<void> {
  console.log('[Supabase] 🔵 saveProfileData called:', {
    userId,
    profileData: {
      nombre: profile.nombre,
      telefono: profile.telefono,
    },
  })

  const { error } = await supabase.from('users').update({ profile_data: profile }).eq('id', userId)

  if (error) {
    console.error('[Supabase] ❌ Error saving profile:', error)
    throw error
  }

  console.log('[Supabase] ✅ Profile saved successfully')
}

/**
 * Validate that data was actually saved to Supabase by loading it back
 */
export async function validateDataPersistence(userId: string): Promise<boolean> {
  try {
    console.log(
      '[Supabase] 🟡 Validando que los datos se guardaron en Supabase para userId:',
      userId
    )
    const { data, error } = await supabase
      .from('users')
      .select('id, monthly_income, monthly_savings, updated_at')
      .eq('id', userId)
      .single()

    if (error) {
      console.error('[Supabase] ❌ Validación falló - usuario no encontrado en DB:', {
        error: error.message,
        code: error.code,
        userId,
      })
      return false
    }

    if (!data) {
      console.error('[Supabase] ❌ Validación falló - DB devolvió vacío')
      return false
    }

    console.log('[Supabase] 🟢 ✅ Validación exitosa - datos existen en Supabase:', {
      userId,
      updatedAt: data.updated_at,
      monthlyIncome: data.monthly_income,
    })
    return true
  } catch (e) {
    console.error('[Supabase] ❌ Validación error (exception):', e)
    return false
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// DELETE ALL USER DATA
// Borra todos los datos financieros del usuario en Supabase.
// NO borra la cuenta ni el perfil (tabla users) — el usuario sigue autenticado.
// Se usa desde "Eliminar datos" en Perfil.
// ─────────────────────────────────────────────────────────────────────────────
export async function deleteAllUserData(userId: string): Promise<void> {
  console.log('[Supabase] 🗑️ Iniciando borrado completo para userId:', userId)
  const tables = [
    'expenses',
    'extra_incomes',
    'monthly_records',
    'pockets',
    'concept_map',
    'learned_category_map',
    'investment_payments',
    'investments',
  ] as const

  for (const table of tables) {
    const { error } = await supabase.from(table).delete().eq('user_id', userId)
    if (error) {
      console.warn(`[Supabase] ⚠️ Error borrando ${table}:`, error.message)
    } else {
      console.log(`[Supabase] ✅ ${table} borrado`)
    }
  }
  console.log('[Supabase] 🗑️ Borrado completo finalizado')
}

// ─────────────────────────────────────────────────────────────────────────────
// INVESTMENTS SYNC
// Funciones independientes para las tablas investments e investment_payments.
// No tocan StoredData ni ninguna otra tabla existente.
// ─────────────────────────────────────────────────────────────────────────────

export async function saveInvestmentsData(
  userId: string,
  investments: Investment[],
  payments: InvestmentPayment[]
): Promise<void> {
  // Upsert inversiones existentes
  if (investments.length > 0) {
    const { error } = await supabase.from('investments').upsert(
      investments.map((inv) => ({
        id: inv.id,
        user_id: userId,
        name: inv.name,
        type: inv.type,
        total_amount: inv.totalAmount ?? null,
        start_date: inv.startDate,
        notes: inv.notes ?? null,
        has_interest: inv.hasInterest,
        interest_rate: inv.interestRate ?? null,
        interest_type: inv.interestType ?? null,
        interest_frequency: inv.interestFrequency ?? null,
        updated_at: inv.updatedAt,
      })),
      { onConflict: 'id' }
    )
    if (error) console.warn('[Supabase] ⚠️ Error guardando investments:', error.message)
  }

  // Borrar inversiones eliminadas localmente
  const invIds = investments.map((i) => i.id)
  if (invIds.length > 0) {
    await supabase
      .from('investments')
      .delete()
      .eq('user_id', userId)
      .not('id', 'in', `(${invIds.join(',')})`)
  } else {
    // Sin inversiones locales → borrar todas las del usuario en Supabase
    await supabase.from('investments').delete().eq('user_id', userId)
  }

  // Upsert pagos existentes
  if (payments.length > 0) {
    const { error } = await supabase.from('investment_payments').upsert(
      payments.map((p) => ({
        id: p.id,
        investment_id: p.investmentId,
        user_id: userId,
        date: p.date,
        amount: p.amount,
        notes: p.notes ?? null,
      })),
      { onConflict: 'id' }
    )
    if (error) console.warn('[Supabase] ⚠️ Error guardando investment_payments:', error.message)
  }

  // Borrar pagos eliminados localmente
  const pymtIds = payments.map((p) => p.id)
  if (pymtIds.length > 0) {
    await supabase
      .from('investment_payments')
      .delete()
      .eq('user_id', userId)
      .not('id', 'in', `(${pymtIds.join(',')})`)
  } else {
    // Sin pagos locales → borrar todos los del usuario en Supabase
    await supabase.from('investment_payments').delete().eq('user_id', userId)
  }
}

export async function loadInvestmentsData(
  userId: string
): Promise<{ investments: Investment[]; payments: InvestmentPayment[] } | null> {
  const { data: invData, error: invError } = await supabase
    .from('investments')
    .select('*')
    .eq('user_id', userId)

  if (invError) {
    console.warn('[Supabase] ⚠️ Error cargando investments:', invError.message)
    return null
  }

  const { data: pymtData, error: pymtError } = await supabase
    .from('investment_payments')
    .select('*')
    .eq('user_id', userId)

  if (pymtError) {
    console.warn('[Supabase] ⚠️ Error cargando investment_payments:', pymtError.message)
    return null
  }

  return {
    investments: (invData ?? []).map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      type: r.type,
      totalAmount: r.total_amount ?? undefined,
      startDate: r.start_date,
      notes: r.notes ?? undefined,
      hasInterest: r.has_interest,
      interestRate: r.interest_rate ?? undefined,
      interestType: r.interest_type ?? undefined,
      interestFrequency: r.interest_frequency ?? undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
    payments: (pymtData ?? []).map((r) => ({
      id: r.id,
      investmentId: r.investment_id,
      userId: r.user_id,
      date: r.date,
      amount: r.amount,
      notes: r.notes ?? undefined,
      createdAt: r.created_at,
    })),
  }
}
