'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'

import { AddExpenseSheet } from '../components/AddExpenseSheet'
import { BottomNavigation } from '../components/BottomNavigation'
import { ExportSheet } from '../components/ExportSheet'
import { OfflineIndicator } from '../components/OfflineIndicator'

import { DashboardScreen } from '../screens/DashboardScreen'
import { TransactionsScreen } from '../screens/TransactionsScreen'
import { BudgetScreen } from '../screens/BudgetScreen'
import { calculateFinancialSnapshot } from '../lib/financialEngine'
import { calculateCarryOver } from '../lib/carryOver'
import { getOrCreateMonth, inheritPockets } from '../lib/monthRecord'
import { InvestmentsScreen } from '../screens/InvestmentsScreen'
import { useInvestments } from '../lib/hooks/useInvestments'
import { useRecurring, useRecurringAuto } from '../lib/hooks/useRecurring'
import { useCommitments } from '../lib/hooks/useCommitments'
import { checkAccountData } from '../lib/accountCheck'
import { ProfileScreen } from '../screens/ProfileScreen'
import { OnboardingScreen } from '../screens/OnboardingScreen'
import { WelcomeScreen } from '../screens/WelcomeScreen'
import { RecoveryScreen } from '../screens/RecoveryScreen'

import { COUNTRIES, DS } from '../lib/config'
import type { CountryCode, CountryConfig } from '../lib/config'
import type {
  Expense,
  ExtraIncome,
  ExpensePayload,
  Pocket,
  StoredData,
  TabId,
  MonthRecord,
} from '../lib/types'
import {
  getCurrentMonth,
  normalizePockets,
  normalizeKey,
  extractConcept,
  parseAmount,
  getDefaultMonthRecord,
  normalizeMonthKey,
} from '../lib/utils'
import { onAuthStateChanged, logOut, generateGuestUserId, requireUserId } from '../lib/auth'
import type { AuthUser } from '../lib/auth'
import type { AuthChangeEvent } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import {
  repairStoredData,
  repairMonthRecord,
  UNASSIGNED_POCKET_ID,
  generateStarterPockets,
} from '../lib/dataMigration'
import { parseStoredData } from '../lib/parseData'
import { normalizePocketNames, capitalizeWords } from '../lib/migrations'
import {
  saveUserData,
  loadUserData,
  saveProfileData,
  validateDataPersistence,
  migrateGuestDataToAuthenticatedUser,
  deleteAllUserData,
} from '../lib/supabase'

// ─────────────────────────────────────────────────────────────────────────────
// STORAGE
// ─────────────────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'tranquilo_v1'
const ONBOARDING_FLAG = 'hasOnboarded'
// Bandera de restauración única: una vez puesta, el bloque de restauración
// de abril 2026 nunca vuelve a ejecutarse. Así los gastos nuevos del usuario
// nunca son sobreescritos por datos hardcodeados.
const APRIL_RESTORED_FLAG = 'april2026_v1_restored'

// Helper function to convert any error type to a readable message
function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  if (error && typeof error === 'object') {
    // Handle Supabase errors and similar objects
    const obj = error as Record<string, unknown>
    if (obj.message && typeof obj.message === 'string') {
      return obj.message
    }
    if (obj.error && typeof obj.error === 'string') {
      return obj.error
    }
    if (obj.hint && typeof obj.hint === 'string') {
      return obj.hint
    }
    try {
      return JSON.stringify(obj).substring(0, 200)
    } catch {
      return 'Error desconocido'
    }
  }
  return String(error) || 'Error desconocido'
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Obtener ID de usuario garantizado (nunca null)
// ─────────────────────────────────────────────────────────────────────────────
// Esta función centraliza la lógica de obtener un ID válido.
// Garantiza que siempre hay un ID (auth o guest), sin circulando `string | null`.
function getValidUserId(userId: string | null, guestUserId: string | null): string | null {
  if (userId) return userId
  if (guestUserId) return guestUserId

  // Fallback: intentar recuperar del localStorage
  const storedGuest = localStorage.getItem('guest_id')
  if (storedGuest) return storedGuest

  // No hay ID disponible
  return null
}

function createEntityId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

// ─────────────────────────────────────────────────────────────────────────────
// ROOT
// ─────────────────────────────────────────────────────────────────────────────
export default function Home() {
  // Track if component is mounted to avoid state updates on unmounted components
  const isMountedRef = useRef(true)
  // Track if data has been loaded from Supabase/localStorage successfully.
  // Used to prevent auto-save from overwriting good data with empty data during initial load.
  const dataLoadedRef = useRef(false)
  // Tracks which user ID data was last loaded for (to detect real auth changes vs token refreshes).
  const loadedForUserRef = useRef<string | null>(null)
  // Guards against stale async initializeApp runs overwriting fresh state.
  const loadRunIdRef = useRef(0)
  // Tracks which userId has already had the post-auth save triggered (prevents double-fire).
  const authSavedForUserRef = useRef<string | null>(null)
  // Mutex: prevents concurrent Supabase saves (upsert+delete-stale is not safe under concurrency)
  const saveInProgressRef = useRef(false)
  // Un guardado que llegó mientras otro corría NO se descarta: se anota y, al terminar el que
  // corría, se vuelve a lanzar con el estado más reciente (antes se perdía hasta el próximo cambio).
  const resaveRequestedRef = useRef(false)
  // Si la conexión se cortó mientras la app estaba oculta (Android congela la app al salir),
  // se reintenta al volver, sin mostrar un error alarmante.
  const retrySaveOnVisibleRef = useRef(false)
  const [saveTick, setSaveTick] = useState(0)
  const releaseSave = useCallback(() => {
    saveInProgressRef.current = false
    if (resaveRequestedRef.current) {
      resaveRequestedRef.current = false
      setSaveTick((tick) => tick + 1)
    }
  }, [])
  // Tracks which userId already triggered the guest→auth migration (prevents double-fire:
  // React invoca dos veces las funciones updater de setState en dev/Strict Mode, y este
  // efecto async no puede vivir dentro de un updater sin duplicarse).
  const migrationTriggeredForUserRef = useRef<string | null>(null)

  const [hydrated, setHydrated] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [guestUserId, setGuestUserId] = useState<string | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [screen, setScreen] = useState<'login' | 'recovery' | 'onboarding' | 'main'>('login')
  const [profileData, setProfileData] = useState<import('../lib/types').UserProfile | undefined>(
    undefined
  )
  const [activeTab, setActiveTab] = useState<TabId>('inicio')
  const [exportOpen, setExportOpen] = useState(false)

  const [countryCode, setCountryCode] = useState<CountryCode>('CO')
  // ── ÚNICA FUENTE DE VERDAD: monthlyHistory ────────────────────────────────
  // Contiene TODOS los datos financieros por mes
  // Estructura: monthlyHistory[month] = { income, savings, expenses, extraIncomes, pockets }
  const [monthlyHistory, setMonthlyHistory] = useState<Record<string, MonthRecord>>({})

  const [conceptMap, setConceptMap] = useState<Record<string, string>>({})
  const [currentMonth, setCurrentMonth] = useState<string>(getCurrentMonth)

  const [activeMonth, setActiveMonth] = useState<string>(getCurrentMonth)

  const {
    investments,
    payments: investmentPayments,
    addInvestment,
    updateInvestment,
    deleteInvestment,
    addPayment,
    updatePayment,
    removePayment,
  } = useInvestments(userId || guestUserId)
  const recurringOwner = userId || guestUserId
  const recurring = useRecurring(recurringOwner)
  const commitments = useCommitments(recurringOwner)
  const recurringMonth = getCurrentMonth()
  const [checkedRecurringMonth, setCheckedRecurringMonth] = useState<string>()
  const [recurringDataOwner, setRecurringDataOwner] = useState<string | null>(null)
  const recurringLoadKey =
    recurringOwner === recurringDataOwner ? recurringOwner + ':' + recurringMonth : ''

  const investmentPaymentsThisMonth = investmentPayments
    .filter((p) => p.date.startsWith(activeMonth))
    .reduce((sum, p) => sum + p.amount, 0)

  const [isPrivacyMode, setIsPrivacyMode] = useState(false)
  const [learnedCategoryMap, setLearnedCategoryMap] = useState<Record<string, string>>({})
  // Force Vercel rebuild - cache invalidation marker v2

  // ── SYNC ERROR TRACKING ────────────────────────────────────────────────────
  const [syncError, setSyncError] = useState<string | null>(null)
  const [onboardingError, setOnboardingError] = useState<string | null>(null)
  const [lastSyncTime, setLastSyncTime] = useState<number | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)
  const [isAuthenticating, setIsAuthenticating] = useState(false)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [editingIncome, setEditingIncome] = useState<ExtraIncome | null>(null)
  const [defaultSheetType, setDefaultSheetType] = useState<'income' | 'expense' | null>(null)

  const config: CountryConfig = COUNTRIES[countryCode]

  // ── RESET TOTAL DE ESTADO DE USUARIO ───────────────────────────────────────
  // Principio: "un cambio de usuario = iniciar una aplicación completamente nueva".
  // Destruye TODO el estado en memoria perteneciente al usuario anterior, el perfil
  // global cacheado en localStorage y los refs-guard de carga/guardado. Se invoca en
  // el límite de autenticación (logout o cambio a otro usuario autenticado) ANTES de
  // que corran initializeApp y AUTH-SAVE, de modo que no exista ningún residuo que
  // leer o persistir bajo el nuevo userId.
  const resetUserScopedState = useCallback(() => {
    console.log('[AUTH] 🧹 Reset total de estado de usuario (cambio de identidad)')
    // Datos financieros y de perfil (estado React)
    setProfileData(undefined)
    setMonthlyHistory({})
    setCheckedRecurringMonth(undefined)
    setRecurringDataOwner(null)
    setConceptMap({})
    setLearnedCategoryMap({})
    setCountryCode('CO')
    setIsPrivacyMode(false)
    setActiveMonth(getCurrentMonth())
    setCurrentMonth(getCurrentMonth())
    // Vista / UI transitoria
    setActiveTab('inicio')
    setSheetOpen(false)
    setEditingExpense(null)
    setEditingIncome(null)
    setDefaultSheetType(null)
    setSyncError(null)
    setLastSyncTime(null)
    setIsSyncing(false)
    setIsAuthenticating(false)
    // Perfil global cacheado (NO está user-scoped: fuente del leak de perfil entre cuentas)
    if (typeof window !== 'undefined') {
      localStorage.removeItem('tranquilo_profile')
    }
    // Refs-guard: forzar recarga limpia para el próximo usuario y re-armar AUTH-SAVE
    dataLoadedRef.current = false
    loadedForUserRef.current = null
    authSavedForUserRef.current = null
    migrationTriggeredForUserRef.current = null
  }, [])

  // ── HANDLE AUTH: Update state when auth changes ────────────────────────────
  const handleAuth = useCallback(
    async (event: AuthChangeEvent, user: AuthUser | null) => {
      // Guard: only update state if component is still mounted
      if (!isMountedRef.current) {
        console.warn('[AUTH] 🚫 Component not mounted, ignoring auth event')
        return
      }

      console.log(`[AUTH] ═══════════════════════════════════════════════════════════`)
      console.log(
        `[AUTH] 🔔 Auth event=${event}:`,
        user ? `✅ Logged in as ${user.email} (uid: ${user.uid})` : '❌ Not logged in'
      )
      console.log(`[AUTH] ═══════════════════════════════════════════════════════════`)

      // CRITICAL FIX: For INITIAL_SESSION, Supabase may not pass the user object
      // So we need to fetch the current session explicitly
      let currentUser = user
      if (event === 'INITIAL_SESSION' && !user) {
        console.log(`[AUTH] ⚠️ INITIAL_SESSION fired without user, fetching current session...`)
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession()
          if (session?.user) {
            currentUser = {
              uid: session.user.id,
              email: session.user.email || '',
            }
            console.log(
              `[AUTH] ✅ Found user in session: ${currentUser.email} (${currentUser.uid})`
            )
          } else {
            console.log(`[AUTH] ❌ No user found in session`)
          }
        } catch (error) {
          console.error(`[AUTH] ❌ Error fetching session:`, error)
        }
      }

      // ── CAMBIO DE IDENTIDAD → RESET TOTAL (app nueva) ──────────────────────
      // Se destruye el estado del usuario anterior ANTES de cargar/guardar el nuevo.
      //   • SIGNED_OUT  → fin de sesión (incluye el paso previo de cualquier A→B).
      //   • SIGNED_IN con un usuario autenticado DISTINTO al último cargado, sin que
      //     el previo fuera el invitado en curso (eso sería una migración guest→auth,
      //     que SÍ debe conservar los datos del invitado para migrarlos).
      const prevLoadedId = loadedForUserRef.current
      const isSignOut = event === 'SIGNED_OUT'
      const isDifferentAuthUser =
        !!currentUser &&
        !!prevLoadedId &&
        prevLoadedId !== currentUser.uid &&
        prevLoadedId !== guestUserId
      if (isSignOut || isDifferentAuthUser) {
        resetUserScopedState()
      }

      // Store authenticated user state if present
      if (currentUser) {
        console.log(`[AUTH] 🟢 Setting authenticated userId: ${currentUser.uid}`)
        setUserId(currentUser.uid)
        setUserEmail(currentUser.email)
      } else {
        console.log(`[AUTH] 🔴 Clearing userId (user logged out)`)
        setUserId(null)
        setUserEmail(null)

        // Generate guest ID for unauthenticated users
        let guest = localStorage.getItem('guest_id')
        const isValidUUID =
          guest && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(guest)

        if (!guest || !isValidUUID) {
          // Before generating a new guest ID, try to recover an existing one from stored data.
          // This handles the case where guest_id was lost (cookie clear, incognito) but
          // the tranquilo_v1_<id> data key is still present in localStorage.
          const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
          const dataKeyPrefix = `${STORAGE_KEY}_`
          const recoveredIds: string[] = []
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (key?.startsWith(dataKeyPrefix)) {
              const candidateId = key.slice(dataKeyPrefix.length)
              if (uuidPattern.test(candidateId)) {
                recoveredIds.push(candidateId)
              }
            }
          }
          if (recoveredIds.length === 1) {
            guest = recoveredIds[0]
            console.log(`[AUTH] 🟠 Recovered existing guestUserId from data key: ${guest}`)
            localStorage.setItem('guest_id', guest)
          } else {
            guest = generateGuestUserId()
            console.log(`[AUTH] 🟠 Generated new guestUserId: ${guest}`)
            localStorage.setItem('guest_id', guest)
          }
        }
        setGuestUserId(guest)
      }

      setAuthLoading(false)

      // PASSWORD_RECOVERY en root page: ocurre cuando Supabase redirige al Site URL
      // en lugar de al redirect URL configurado (/reset-password).
      // En lugar de dejar que SIGNED_IN lo mande al dashboard, redirigimos
      // a la ruta correcta para que el usuario pueda establecer su contraseña.
      if (event === 'PASSWORD_RECOVERY') {
        console.log(
          '[AUTH] 🔑 PASSWORD_RECOVERY recibido en root page → redirigiendo a /reset-password'
        )
        if (typeof window !== 'undefined') {
          // ?recovery=1 indica a /reset-password que verifique la sesión activa
          // aunque no haya ?code= ni #access_token= en la URL
          window.location.replace('/reset-password?recovery=1')
        }
        return
      }

      // Disparar migración guest→auth UNA sola vez por usuario real, FUERA del
      // updater de setScreen: React (Strict Mode, dev) invoca dos veces las
      // funciones updater pasadas a setState para detectar impurezas. Este
      // efecto (llamada async a Supabase) vivía dentro de ese updater y se
      // duplicaba en cada login, causando dos ejecuciones paralelas de
      // migrateGuestDataToAuthenticatedUser (lib/supabase.ts) — cada una con
      // su propio upsert a "users" — que chocaban contra el unique de email.
      if (
        event === 'SIGNED_IN' &&
        currentUser &&
        guestUserId &&
        guestUserId !== currentUser.uid &&
        migrationTriggeredForUserRef.current !== currentUser.uid
      ) {
        migrationTriggeredForUserRef.current = currentUser.uid
        console.log(
          `[Auth] 🔄 INICIANDO migración: invitado (${guestUserId}) → autenticado (${currentUser.uid})...`
        )
        setIsAuthenticating(true)

        migrateGuestDataToAuthenticatedUser(guestUserId, currentUser.uid)
          .then(async (result) => {
            if (result.success) {
              console.log(
                `[Auth] ✅ Migración Supabase completa: ${result.itemsMigrated} items migrados`
              )

              // CRITICAL: After Supabase migration, ensure ALL data is saved with the new authenticated userId
              // This includes pockets which may have been in guest localStorage
              console.log(
                `[Auth] 🔄 FASE 2: Guardando datos completos con nuevo userId autenticado...`
              )

              // Load current data to verify migration success
              try {
                const migratedData = await loadUserData(currentUser.uid)
                if (migratedData) {
                  console.log(`[Auth] ✅ Datos verificados de Supabase post-migración:`, {
                    monthsCount: migratedData.monthlyHistory
                      ? Object.keys(migratedData.monthlyHistory).length
                      : 0,
                    hasProfile: !!migratedData.profile,
                  })
                }
              } catch (verifyError) {
                console.warn(
                  `[Auth] ⚠️ No se pudo verificar datos post-migración (no bloqueante):`,
                  verifyError
                )
              }

              setGuestUserId(null)
            } else {
              console.warn(`[Auth] ⚠️ Migración falló: ${result.error}`)
            }
          })
          .catch((error) => {
            console.error('[Auth] ❌ Error inesperado en migración:', error)
          })
          .finally(() => {
            setIsAuthenticating(false)
          })
      }

      // Single source of truth for auth-driven navigation.
      setScreen((prev) => {
        console.log(`[AUTH] 🔷 Screen transition logic: event=${event}, current screen=${prev}`)
        switch (event) {
          case 'SIGNED_OUT': {
            console.log(`[AUTH] → Navigating to login (user signed out)`)
            return 'login'
          }
          case 'SIGNED_IN': {
            if (!currentUser) {
              console.log(`[AUTH] ⚠️ SIGNED_IN event but no user object, returning to login`)
              return 'login'
            }

            console.log(`[AUTH] ✅ User authenticated: ${currentUser.email} (${currentUser.uid})`)

            const hasOnboarded =
              localStorage.getItem(`${ONBOARDING_FLAG}_${currentUser.uid}`) === 'true'
            const nextScreen = hasOnboarded ? 'main' : 'onboarding'
            console.log(
              `[AUTH] → Navigating to ${nextScreen} (user has onboarded: ${hasOnboarded})`
            )
            return nextScreen
          }
          case 'INITIAL_SESSION': {
            console.log(`[AUTH] 📋 INITIAL_SESSION event`)
            // Si ya hay sesión activa, navegar directamente sin mostrar login
            if (currentUser) {
              const hasOnboarded =
                localStorage.getItem(`${ONBOARDING_FLAG}_${currentUser.uid}`) === 'true'
              const nextScreen = hasOnboarded ? 'main' : 'onboarding'
              console.log(
                `[AUTH] → Navigating to ${nextScreen} (existing session, currentUser=${currentUser.email})`
              )
              return nextScreen
            }
            console.log(`[AUTH] → Keeping current screen (no active session)`)
            return prev
          }
          case 'TOKEN_REFRESHED': {
            console.log(`[AUTH] 🔄 TOKEN_REFRESHED (no screen change needed)`)
            // Token refresh ocurre durante sesión activa — no re-navegar
            return prev
          }
          default: {
            console.log(`[AUTH] ⚠️ Unknown auth event: ${event}`)
            return prev
          }
        }
      })
    },
    [guestUserId, resetUserScopedState]
  )

  // ── AUTH STATE LISTENER ────────────────────────────────────────────────────
  // Subscribe to Supabase auth state changes
  useEffect(() => {
    isMountedRef.current = true
    console.log('[AUTH-LISTENER] 🎯 Registering Supabase auth state listener...')

    const unsubscribe = onAuthStateChanged((event, user) => {
      console.log(
        `[onAuthStateChanged] 🔔 Listener fired: event=${event}, user=${user ? `${user.email} (${user.uid})` : 'null'}`
      )
      handleAuth(event, user)
    })

    console.log('[AUTH-LISTENER] ✅ Listener registered successfully')

    return () => {
      isMountedRef.current = false
      console.log('[AUTH-LISTENER] 🛑 Unsubscribing from auth state changes')
      unsubscribe()
    }
  }, [handleAuth])

  // ── HELPER: Obtener datos del mes activo (SIEMPRE usa este helper) ──────────
  const getActiveMonthData = useCallback(() => {
    if (monthlyHistory[activeMonth]) {
      return monthlyHistory[activeMonth]
    }

    // Si el mes no existe, heredar los bolsillos (con presupuestos) del mes anterior
    // que los tenga. Ver lib/monthRecord.ts.
    return getOrCreateMonth(monthlyHistory, activeMonth)
  }, [monthlyHistory, activeMonth])

  // ── RESET: Limpiar datos corruptos y forzar onboarding ────────────────────
  const resetData = useCallback(() => {
    if (!userId) return
    console.warn('Data reset due to inconsistent financial state')
    const userStorageKey = `${STORAGE_KEY}_${userId}`
    localStorage.removeItem(userStorageKey)
    localStorage.removeItem(`${ONBOARDING_FLAG}_${userId}`)
    setMonthlyHistory({})
    setConceptMap({})
    setLearnedCategoryMap({})
    setCountryCode('CO')
    setActiveMonth(getCurrentMonth())
    setCurrentMonth(getCurrentMonth())
    setScreen('onboarding')
  }, [userId])

  // ── Load from localStorage + Firestore ────────────────────────────────────
  // IMPORTANTE: la restauración de abril 2026 ocurre AQUÍ, de forma síncrona,
  // escribiendo directo a localStorage ANTES de actualizar el estado React.
  // Así no hay condiciones de carrera entre useEffects separados.
  //
  // FIREBASE DUAL STORAGE:
  // 1. Load localStorage first (offline-first, always available)
  // 2. Load from Firestore in background (merge strategy)
  useEffect(() => {
    // Capture userId to maintain type narrowing across async boundary
    const currentUserId: string | null = userId

    const runId = ++loadRunIdRef.current
    const initializeApp = async () => {
      // ⚠️ CRITICAL: Guard against undefined userId and guestUserId
      if (!currentUserId && !guestUserId) {
        console.warn(
          '[initializeApp] Exiting early: currentUserId and guestUserId not available yet'
        )
        return
      }

      try {
        console.log('═══════════════════════════════════════════════════════════')
        console.log('[initializeApp] 🔷 INICIANDO CARGA DE DATOS')
        console.log('═══════════════════════════════════════════════════════════')
        console.log('[initializeApp] userId autenticado:', currentUserId)
        console.log('[initializeApp] guestUserId:', guestUserId)

        // ── LOAD FROM SUPABASE (fuente de verdad) ─────────────────────────────
        let data: StoredData = {}
        const loadUserId = currentUserId || guestUserId
        if (loadUserId) {
          console.log('[initializeApp] 🔷 Cargando de Supabase con loadUserId:', loadUserId)
          const supabaseData = await loadUserData(loadUserId)
          if (supabaseData) {
            data = supabaseData
            console.log('[initializeApp] ✅ Datos cargados de Supabase:', {
              monthsCount: data.monthlyHistory ? Object.keys(data.monthlyHistory).length : 0,
              hasProfile: !!data.profile,
              monthlyIncome: data.monthlyIncome,
            })
          } else {
            console.log('[initializeApp] ⚠️ Sin datos en Supabase (usuario nuevo?)')
          }
        }

        // ── FALLBACK: Load from localStorage with smart key selection ────────
        // FIX: When user authenticates, search BOTH currentUserId and guestUserId keys
        // This prevents data loss during guest→authenticated transition
        const hasSupabaseHistory =
          data.monthlyHistory && Object.keys(data.monthlyHistory).length > 0

        let localStorageData: StoredData | null = null
        let usedStorageKey: string | null = null

        // Try currentUserId key first (if authenticated)
        if (currentUserId) {
          const authStorageKey = `${STORAGE_KEY}_${currentUserId}`
          const raw = localStorage.getItem(authStorageKey)
          if (raw) {
            try {
              localStorageData = parseStoredData(JSON.parse(raw))
              usedStorageKey = authStorageKey
              console.log('[initializeApp] ✅ localStorage encontrado bajo ID autenticado:', {
                key: authStorageKey,
                monthsCount: localStorageData.monthlyHistory
                  ? Object.keys(localStorageData.monthlyHistory).length
                  : 0,
              })
            } catch {
              console.log('[initializeApp] ❌ Error parsing localStorage para ID autenticado')
            }
          }
        }

        // If not found under currentUserId, try guestUserId key (handles auth transition)
        if (!localStorageData && guestUserId) {
          const guestStorageKey = `${STORAGE_KEY}_${guestUserId}`
          const raw = localStorage.getItem(guestStorageKey)
          if (raw) {
            try {
              localStorageData = parseStoredData(JSON.parse(raw))
              usedStorageKey = guestStorageKey
              console.log('[initializeApp] ✅ localStorage encontrado bajo ID invitado:', {
                key: guestStorageKey,
                monthsCount: localStorageData.monthlyHistory
                  ? Object.keys(localStorageData.monthlyHistory).length
                  : 0,
              })
            } catch {
              console.log('[initializeApp] ❌ Error parsing localStorage para ID invitado')
            }
          }
        }

        // If data was found under guestUserId but user is now authenticated,
        // migrate it to the authenticated key in localStorage
        if (
          localStorageData &&
          currentUserId &&
          usedStorageKey === `${STORAGE_KEY}_${guestUserId}`
        ) {
          const authStorageKey = `${STORAGE_KEY}_${currentUserId}`
          console.log('[initializeApp] 🔄 Migrando localStorage: invitado → autenticado')
          localStorage.setItem(authStorageKey, JSON.stringify(localStorageData))
          console.log('[initializeApp] ✅ localStorage migrado a ID autenticado')
        }

        // If no Supabase history, use localStorage entirely
        if (!hasSupabaseHistory) {
          if (localStorageData) {
            console.log(
              '[initializeApp] 🔷 Sin datos en Supabase, usando localStorage completamente'
            )
            data = localStorageData
          } else {
            console.log('[initializeApp] ❌ Sin datos en localStorage tampoco')
            // Debug: check what keys exist to diagnose key mismatch issue
            const allKeys = Object.keys(localStorage).filter((k) => k.startsWith('tranquilo_v1'))
            console.log('[initializeApp] 🔍 DEBUG: Available tranquilo_v1 keys:', allKeys)
            console.log('[initializeApp] 🔍 DEBUG: IDs a buscar:', {
              auth: currentUserId ? `${STORAGE_KEY}_${currentUserId}` : 'N/A',
              guest: guestUserId ? `${STORAGE_KEY}_${guestUserId}` : 'N/A',
            })
          }
        } else if (localStorageData && data.monthlyHistory) {
          // MERGE: If Supabase has history but localStorage also exists, merge them
          // This handles cases where Supabase schema is incomplete (missing pockets_data column)
          console.log('[initializeApp] 🔷 Supabase + localStorage ambos presentes, merging...')

          // Check if Supabase data is missing pockets in any month.
          // "Missing" = pockets ausente (fila legacy sin per-month). Un array
          // vacío ([]) NO es incompleto: es la decisión del usuario de tener
          // cero bolsillos y debe respetarse, no rellenarse desde localStorage.
          let supabaseIncomplete = false
          for (const [month, monthData] of Object.entries(data.monthlyHistory)) {
            if (!monthData.pockets) {
              supabaseIncomplete = true
              break
            }
          }

          if (supabaseIncomplete && localStorageData.monthlyHistory) {
            console.log(
              '[initializeApp] 🔷 Detectado: Supabase tiene pockets incompletos, fusionando con localStorage...'
            )
            // Merge: for each month in localStorage, if Supabase is missing pockets, use localStorage version
            for (const [month, lsMonthData] of Object.entries(localStorageData.monthlyHistory)) {
              if (!data.monthlyHistory[month]) {
                data.monthlyHistory[month] = lsMonthData
              } else if (
                !data.monthlyHistory[month].pockets &&
                lsMonthData.pockets &&
                lsMonthData.pockets.length > 0
              ) {
                // Rescatar desde localStorage SOLO cuando Supabase no trae pockets
                // (undefined = fila legacy). Un array vacío se respeta tal cual.
                data.monthlyHistory[month].pockets = lsMonthData.pockets
                console.log(
                  `[initializeApp] ✅ Restaurado pockets para ${month} desde localStorage`
                )
              }
            }
          }
        }

        const aprilRestoredKey = currentUserId
          ? `${APRIL_RESTORED_FLAG}_${currentUserId}`
          : `${APRIL_RESTORED_FLAG}_${guestUserId}`
        const aprilRestored = localStorage.getItem(aprilRestoredKey) === 'true'

        // ── REPARAR DATOS CORRUPTOS (PHASE 2) ────────────────────────────────
        // Asegura que todos los 9 bolsillos estén presentes
        // Detecta y reporta gastos con nombres genéricos ("Expense 1", etc)
        data = repairStoredData(data)

        // ── CARGA DE ESTADO REACT ──────────────────────────────────────────────
        // Re-leer la bandera DESPUÉS de posible restauración
        const onboardingKey = currentUserId
          ? `${ONBOARDING_FLAG}_${currentUserId}`
          : `${ONBOARDING_FLAG}_${guestUserId}`
        const hasOnboarded = localStorage.getItem(onboardingKey) === 'true'
        const country = (data.countryCode as CountryCode) ?? 'CO'

        console.log('[initializeApp] State loading:', {
          hasOnboarded,
          monthsLoaded: data.monthlyHistory ? Object.keys(data.monthlyHistory) : [],
          expensesInApril: data.monthlyHistory?.['2026-04']?.expenses?.length ?? 0,
        })

        setCountryCode(country)
        setConceptMap(data.conceptMap ?? {})
        setLearnedCategoryMap(data.learnedCategoryMap ?? {})
        if (data.isPrivacyMode) setIsPrivacyMode(true)

        // ── RESTAURAR PERFIL: Prioridad Supabase > localStorage ──────────
        if (data.profile) {
          console.log('[initializeApp] ✅ Perfil cargado de Supabase:', {
            nombre: data.profile.nombre,
            email: data.profile.email,
            telefono: data.profile.telefono,
            pais: data.profile.pais,
          })
          setProfileData(data.profile)
          // Guardar en localStorage para fallback offline
          localStorage.setItem('tranquilo_profile', JSON.stringify(data.profile))
        } else {
          // Si no hay en Supabase, intentar restaurar desde localStorage
          const savedProfile = localStorage.getItem('tranquilo_profile')
          if (savedProfile) {
            try {
              const profile = JSON.parse(savedProfile)
              console.log('[initializeApp] ✅ Perfil restaurado de localStorage')
              setProfileData(profile)
            } catch {
              console.log('[initializeApp] ⚠️ localStorage profile corrupto')
            }
          } else {
            console.log('[initializeApp] ⚠️ Sin perfil guardado')
          }
        }

        if (data.monthlyHistory && Object.keys(data.monthlyHistory).length > 0) {
          // Ignore stale load runs or late loads after data is already initialized.
          if (loadRunIdRef.current !== runId || dataLoadedRef.current) {
            console.warn('[initializeApp] Skipping stale load to avoid state overwrite')
            setHydrated(true)
            return
          }
          // Normalizar pocketNames (decodificar encoding issues y capitalizar)
          const normalizedData = normalizePocketNames(data)

          // Normalizar keys de meses a formato YYYY-MM
          const history: Record<string, MonthRecord> = {}
          for (const [month, record] of Object.entries(normalizedData.monthlyHistory!)) {
            const normalizedMonth = normalizeMonthKey(month)
            const rec = record as MonthRecord
            history[normalizedMonth] = {
              income: rec.income ?? 0,
              savings: rec.savings ?? 0,
              expenses: rec.expenses ?? [],
              extraIncomes: rec.extraIncomes ?? [],
              pockets: rec.pockets ?? [],
              manualBudget: rec.manualBudget,
            }
          }
          console.log(
            '[initializeApp] Setting monthlyHistory with',
            Object.keys(history).length,
            'months'
          )
          setMonthlyHistory(history)
          // Mark data as loaded (we have actual data from Supabase/localStorage)
          dataLoadedRef.current = true
          setRecurringDataOwner(loadUserId)

          // Always display the current month by default
          const availableMonths = Object.keys(history)
          if (availableMonths.length > 0) {
            const targetMonth = getCurrentMonth()
            setActiveMonth(targetMonth)
            // NOTE: currentMonth should ALWAYS be the actual current month (today), not activeMonth!
            // activeMonth is what the user is viewing, currentMonth is what "today" is
          }

          if (hasOnboarded) {
            setScreen('main')
          } else {
            // Existing user on a fresh device (localStorage cleared, reinstall, or new browser).
            // Supabase has real data → restore the onboarding flag and skip onboarding.
            // Without this, the user would see onboarding, enter new values, and have them
            // conflict with/overwrite their real Supabase data.
            console.log(
              '[initializeApp] ✅ Usuario existente en dispositivo sin flag — restaurando sesión directo a main'
            )
            localStorage.setItem(onboardingKey, 'true')
            setScreen('main')
          }
        } else {
          if (hasOnboarded) setScreen('main')
        }

        // ✅ SUPABASE SYNC: Data loading and auto-save implemented above
      } catch (e) {
        // ignorar JSON malformado
        console.warn('[initializeApp] Error during initialization:', e)
      }
      setHydrated(true)
    }

    console.log('[LoadEffect] Deciding whether to call initializeApp:', {
      currentUserId: !!currentUserId,
      guestUserId: !!guestUserId,
      willInitialize: !!currentUserId || !!guestUserId,
    })

    if (currentUserId || guestUserId) {
      // If the effective user changed (real auth change, not token refresh), allow a fresh load.
      const effectiveId = currentUserId || guestUserId
      if (effectiveId !== loadedForUserRef.current) {
        dataLoadedRef.current = false
      }

      // Only initialize once per user identity. Token refreshes keep the same userId
      // so loadedForUserRef stays the same and we skip the reload correctly.
      if (!dataLoadedRef.current) {
        loadedForUserRef.current = effectiveId
        initializeApp()
      } else {
        console.log(
          '[LoadEffect] Skipping reload — data already loaded for this user, preserving local state'
        )
        setHydrated(true)
      }
    } else {
      setHydrated(true)
    }
  }, [userId, guestUserId])

  // ── GUEST→AUTH MIGRATION: Ensure all data syncs with new authenticated userId ──
  // When a guest user authenticates, ensure a COMPLETE save happens with the new userId
  // This guarantees pockets and all other data migrates from localStorage to Supabase
  useEffect(() => {
    if (!hydrated || !userId || !monthlyHistory || Object.keys(monthlyHistory).length === 0) {
      return
    }

    // Only trigger once per userId — tracked via ref so it's not tied to render cycles.
    if (userId === authSavedForUserRef.current) return

    // DEFENSA DE INTEGRIDAD (independiente del batching): solo se persiste si los
    // datos en memoria pertenecen al usuario actual. loadedForUserRef===userId es la
    // carga normal; loadedForUserRef===guestUserId es la migración guest→auth (única
    // en la que el estado cargado es de otra id de forma legítima). Cualquier otro
    // caso = residuo de otro usuario → se aborta antes de escribir bajo el userId actual.
    if (loadedForUserRef.current !== userId && loadedForUserRef.current !== guestUserId) {
      console.warn(
        '[AUTH-SAVE] ⛔ Estado en memoria no pertenece al usuario actual — guardado abortado'
      )
      return
    }

    if (userId) {
      // Defer if another save is already running — avoids concurrent saveUserData() calls that
      // could race on the delete-stale pass and silently remove recently-saved data.
      // The ref is intentionally NOT set here: the effect will retry on the next dep change
      // (e.g. user interaction) once the in-progress save completes and releases the mutex.
      if (saveInProgressRef.current) {
        console.log('[AUTH-SAVE] ⏭️ Save in progress, deferring to next dep change...')
        resaveRequestedRef.current = true
        return
      }

      // Mark before the async call to prevent double-trigger within the same render cycle.
      authSavedForUserRef.current = userId
      saveInProgressRef.current = true
      console.log('[AUTH-SAVE] 🔄 Nuevo usuario autenticado detectado, haciendo save completo...')
      const activeData = monthlyHistory[activeMonth] ?? getDefaultMonthRecord()
      // Use the CURRENT MONTH's pockets for the legacy global 'pockets' field in Supabase.
      // The Supabase 'pockets' table is global (no per-month column), so it must always reflect
      // today's month. Using activeData.pockets (viewed month) contaminates Supabase's global
      // pockets with historical data, causing other months to inherit wrong budgets on fresh load.
      const currentMonthDataAuth = monthlyHistory[currentMonth] ?? activeData
      const dataToSave: StoredData = {
        monthlyIncome: activeData.income,
        monthlySavings: activeData.savings,
        expenses: activeData.expenses,
        extraIncomes: activeData.extraIncomes,
        pockets: currentMonthDataAuth.pockets,
        monthlyHistory,
        conceptMap,
        learnedCategoryMap,
        currentMonth,
        countryCode,
        isPrivacyMode,
        profile: profileData,
      }

      saveUserData(userId, dataToSave)
        .then(() => {
          console.log('[AUTH-SAVE] ✅ Save completo post-autenticación exitoso')
          setSyncError(null)
          setLastSyncTime(Date.now())
        })
        .catch((error) => {
          const errorMsg = getErrorMessage(error)
          console.error('[AUTH-SAVE] ❌ Error en save post-autenticación:', error)
          setSyncError(`Error sincronizando datos de migración: ${errorMsg}`)
        })
        .finally(releaseSave)
    }
  }, [
    userId,
    guestUserId,
    hydrated,
    monthlyHistory,
    activeMonth,
    conceptMap,
    learnedCategoryMap,
    currentMonth,
    countryCode,
    isPrivacyMode,
    profileData,
    saveTick,
    releaseSave,
  ])

  // ── Persist to localStorage + Supabase ───────────────────────────────────
  // SUPABASE DUAL STORAGE:
  // 1. Save to localStorage IMMEDIATELY (synchronous, always works)
  // 2. Save to Supabase in background (async, non-blocking) - works for authenticated and guest users
  // DEBOUNCE: Only save after 2 seconds without changes (prevents Supabase saturation)
  useEffect(() => {
    if (!hydrated || (!userId && !guestUserId)) return

    // Guard: Don't save during guest→auth migration (prevents race condition with userId switch)
    if (isAuthenticating) {
      console.log('[AUTO-SAVE] Skipping: authentication in progress (guest→auth migration)')
      return
    }

    // CRITICAL: Don't save if onboarding hasn't finished (prevents wiping good data
    // with empty state during initial load or auth state changes)
    const currentSaveUserId = userId || guestUserId
    if (!currentSaveUserId) return
    const onboardingDone =
      localStorage.getItem(`${ONBOARDING_FLAG}_${currentSaveUserId}`) === 'true'

    // Skip save entirely if user hasn't onboarded yet (prevents empty rows in Supabase)
    if (!onboardingDone) {
      console.log('[AUTO-SAVE] Skipping: user has not onboarded yet')
      return
    }

    // If user has onboarded but monthlyHistory is empty, this means the load failed
    // or hasn't finished — don't overwrite Supabase with empty data
    if (Object.keys(monthlyHistory).length === 0) {
      console.warn(
        '[AUTO-SAVE] Skipping save: monthlyHistory empty after onboarding (race condition)'
      )
      return
    }

    // Final guard: only save if data has been loaded (or set by onboarding completion)
    if (!dataLoadedRef.current) {
      console.warn('[AUTO-SAVE] Skipping save: data not yet loaded')
      return
    }

    // Capture userId to ensure type safety in async operations
    const currentUserId = userId

    // Set up debounce timer - wait 2 seconds before saving
    const timer = setTimeout(async () => {
      const activeData = getActiveMonthData()
      console.log(
        `[AUTO-SAVE] Saving data for month ${activeMonth}. ManualBudget:`,
        activeData.manualBudget
      )
      // Use current month's pockets for the global Supabase pockets table. See auth-save for explanation.
      const currentMonthDataForSave = monthlyHistory[currentMonth] ?? activeData
      const dataToSave: StoredData = {
        // Datos del mes actual (para backward compatibility)
        monthlyIncome: activeData.income,
        monthlySavings: activeData.savings,
        expenses: activeData.expenses,
        extraIncomes: activeData.extraIncomes,
        pockets: currentMonthDataForSave.pockets,
        // ÚNICA FUENTE DE VERDAD
        monthlyHistory,
        // Metadatos
        conceptMap,
        learnedCategoryMap,
        currentMonth,
        countryCode,
        isPrivacyMode,
      }

      console.log(`[AUTO-SAVE] Full monthlyHistory[${activeMonth}]:`, monthlyHistory[activeMonth])

      // Save to localStorage (offline cache)
      const saveUserId = currentUserId || guestUserId
      const storageKey = `${STORAGE_KEY}_${saveUserId}`
      try {
        localStorage.setItem(storageKey, JSON.stringify(dataToSave))
        console.log(`[AUTO-SAVE] ✅ localStorage guardado para userId: ${saveUserId}`)
      } catch (error) {
        console.error('[AUTO-SAVE] ❌ Error guardando localStorage:', error)
      }

      // Save to Supabase (primary storage for authenticated and guest users)
      if (saveUserId) {
        if (saveInProgressRef.current) {
          console.log('[AUTO-SAVE] Skipping Supabase save: another save already in progress')
          resaveRequestedRef.current = true
          return
        }
        saveInProgressRef.current = true
        setIsSyncing(true)
        try {
          console.log(`[AUTO-SAVE] 🔷 Guardando a Supabase para userId: ${saveUserId}`, {
            monthlyHistoryMonths: Object.keys(dataToSave.monthlyHistory || {}).length,
            monthlyIncome: dataToSave.monthlyIncome,
          })
          await saveUserData(saveUserId, dataToSave)
          console.log(`[AUTO-SAVE] ✅ Supabase guardado exitosamente`)

          setSyncError(null)
          setLastSyncTime(Date.now())
        } catch (error) {
          const errorMsg = getErrorMessage(error)
          console.error('[AUTO-SAVE] ❌ Error guardando a Supabase:', error)
          if (document.visibilityState === 'hidden') {
            // La app estaba saliendo y el sistema cortó la conexión: no es una falla real.
            // Los datos siguen en el dispositivo; se reintenta al volver.
            retrySaveOnVisibleRef.current = true
          } else {
            setSyncError(`Error de sincronización: ${errorMsg}`)
          }
        } finally {
          releaseSave()
          setIsSyncing(false)
        }
      }
    }, 2000)

    // Clean up timer on unmount or when dependencies change
    return () => clearTimeout(timer)
  }, [
    hydrated,
    userId,
    guestUserId,
    monthlyHistory,
    conceptMap,
    learnedCategoryMap,
    currentMonth,
    countryCode,
    isPrivacyMode,
    activeMonth,
    isAuthenticating,
    saveTick,
    releaseSave,
  ])

  // ── Guardar inmediatamente cuando el usuario sale de la app ───────────────
  // En mobile: cuando presiona Home, cambia de app, o bloquea la pantalla
  // Evita perder datos si la app se cierra antes del debounce de 2 segundos
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible') {
        // Si el guardado al salir se cortó, reintentar ahora que la app volvió.
        if (retrySaveOnVisibleRef.current) {
          retrySaveOnVisibleRef.current = false
          setSaveTick((tick) => tick + 1)
        }
        return
      }
      if (document.visibilityState === 'hidden' && dataLoadedRef.current) {
        const saveUserId = userId || guestUserId
        if (!saveUserId) return

        const onboardingDone = localStorage.getItem(`${ONBOARDING_FLAG}_${saveUserId}`) === 'true'
        if (!onboardingDone || Object.keys(monthlyHistory).length === 0) return

        const activeData = monthlyHistory[activeMonth] ?? getDefaultMonthRecord()
        // Use current month's pockets for the global Supabase pockets table. See auth-save for explanation.
        const currentMonthDataOnHide = monthlyHistory[currentMonth] ?? activeData
        const dataToSave: StoredData = {
          monthlyIncome: activeData.income,
          monthlySavings: activeData.savings,
          expenses: activeData.expenses,
          extraIncomes: activeData.extraIncomes,
          pockets: currentMonthDataOnHide.pockets,
          monthlyHistory,
          conceptMap,
          learnedCategoryMap,
          currentMonth,
          countryCode,
          isPrivacyMode,
        }

        const storageKey = `${STORAGE_KEY}_${saveUserId}`
        try {
          localStorage.setItem(storageKey, JSON.stringify(dataToSave))
          console.log('[VISIBILITY] ✅ localStorage guardado antes de cerrar')
        } catch (storageError) {
          console.warn('[VISIBILITY] ⚠️ Error guardando a localStorage:', storageError)
          // Continue to Supabase even if localStorage fails
        }

        if (saveInProgressRef.current) {
          console.log('[VISIBILITY] Skipping Supabase save: another save already in progress')
          resaveRequestedRef.current = true
          return
        }
        saveInProgressRef.current = true
        try {
          console.log('[VISIBILITY] 🔷 App ocultada, guardando en Supabase inmediatamente...', {
            userId: saveUserId,
            monthlyHistoryMonths: Object.keys(monthlyHistory).length,
          })
          await saveUserData(saveUserId, dataToSave)
          console.log('[VISIBILITY] ✅ Guardado exitoso antes de salir de la app')

          setSyncError(null)
          setLastSyncTime(Date.now())
        } catch (e) {
          // Salir de la app corta la conexión con frecuencia: no se muestra como error. Los datos
          // ya quedaron en el dispositivo y se reintenta al volver a la app.
          console.warn(
            '[VISIBILITY] ⚠️ Guardado al salir interrumpido, se reintentará al volver:',
            e
          )
          retrySaveOnVisibleRef.current = true
        } finally {
          releaseSave()
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [
    userId,
    guestUserId,
    monthlyHistory,
    conceptMap,
    learnedCategoryMap,
    currentMonth,
    countryCode,
    isPrivacyMode,
    activeMonth,
    releaseSave,
  ])

  // ── Safety net: re-fetch current month if empty after hydration ────────────
  // Guards against timing issues where initializeApp loads Supabase data but the
  // current month ends up with 0 expenses in state (e.g. stale localStorage cache
  // that overwrites Supabase data, or race conditions during token refresh).
  // This effect is cheap: it only queries Supabase when expenses are missing, and
  // the query returns immediately if Supabase also has 0 expenses.
  useEffect(() => {
    if (!hydrated) return
    // Guard: don't fire before initializeApp has loaded real data.
    // Without this, the safety-net triggers when hydrated=true but monthlyHistory is still empty
    // (auth resolves → hydrated=true briefly → safety-net queries Supabase → sets global pockets
    // for current month → overwrites per-month pockets with stale global ones → flicker).
    const saveUserId = recurringOwner
    if (!saveUserId || !dataLoadedRef.current || !recurringLoadKey || isAuthenticating) return
    let active = true
    const finishCheck = () => {
      if (active) setCheckedRecurringMonth(recurringLoadKey)
    }
    const cancelCheck = () => {
      active = false
    }

    const currentMonth = recurringMonth
    const currentRecord = monthlyHistory[currentMonth]
    const hasExpenses = (currentRecord?.expenses?.length ?? 0) > 0
    if (hasExpenses) {
      void Promise.resolve().then(finishCheck)
      return cancelCheck
    }

    console.log(
      `[SAFETY-NET] ${currentMonth} has no expenses after hydration. Checking Supabase...`
    )

    Promise.all([
      supabase
        .from('monthly_records')
        .select('*')
        .eq('user_id', saveUserId)
        .eq('month', currentMonth)
        .single(),
      supabase.from('expenses').select('*').eq('user_id', saveUserId).eq('month', currentMonth),
    ])
      .then(([{ data: mr, error: mrErr }, { data: exps, error: expensesError }]) => {
        if (!active) return
        if (!expensesError && (mr ? !mrErr : !exps?.length && mrErr?.code === 'PGRST116')) {
          finishCheck()
        }
        if (mrErr || !mr) return // No monthly record for this month
        const expenses = (exps || []).map((e) => ({
          id: e.id,
          date: e.date,
          amount: e.amount,
          concept: e.concept,
          pocketId: e.pocket_id,
        }))
        if (expenses.length === 0) {
          console.log(`[SAFETY-NET] Supabase confirmed: no expenses for ${currentMonth}`)
          return
        }
        console.log(`[SAFETY-NET] ✅ Loaded ${expenses.length} expenses for ${currentMonth}`)
        setMonthlyHistory((prev) => ({
          ...prev,
          [currentMonth]: {
            income: mr.income ?? 0,
            savings: mr.savings ?? 0,
            expenses,
            extraIncomes: prev[currentMonth]?.extraIncomes ?? [],
            pockets: prev[currentMonth]?.pockets ?? [],
            manualBudget: mr.manual_budget ?? undefined,
          },
        }))
      })
      .catch((err) => {
        console.warn('[SAFETY-NET] Error fetching current month from Supabase:', err)
      })
    return cancelCheck
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, recurringMonth, recurringOwner, recurringLoadKey, isAuthenticating])

  // ── Guardar en Supabase inmediatamente (para acciones críticas) ──────────
  const saveNow = useCallback(
    async (updatedHistory: Record<string, MonthRecord>) => {
      // requireUserId() GARANTIZA un string válido (auth, guest existente, o nuevo guest)
      // Esto resuelve race conditions donde userId/guestUserId aún no están en el estado React
      const saveUserId = await requireUserId()

      // Solo el guard de dataLoadedRef sigue siendo relevante (evita guardar antes de cargar)
      if (!dataLoadedRef.current) {
        console.warn('[SAVE-NOW] Skipping: data not yet loaded')
        return
      }

      const activeData = updatedHistory[activeMonth] ?? getDefaultMonthRecord()
      // Use current month's pockets for the global Supabase pockets table. See auth-save for explanation.
      const currentMonthDataForSaveNow = updatedHistory[currentMonth] ?? activeData
      const dataToSave: StoredData = {
        monthlyIncome: activeData.income,
        monthlySavings: activeData.savings,
        expenses: activeData.expenses,
        extraIncomes: activeData.extraIncomes,
        pockets: currentMonthDataForSaveNow.pockets,
        monthlyHistory: updatedHistory,
        conceptMap,
        learnedCategoryMap,
        currentMonth,
        countryCode,
        isPrivacyMode,
      }

      const storageKey = `${STORAGE_KEY}_${saveUserId}`

      // Save to localStorage (critical for offline support)
      try {
        localStorage.setItem(storageKey, JSON.stringify(dataToSave))
        console.log('[SAVE-NOW] ✅ localStorage guardado')
      } catch (storageError) {
        console.error('[SAVE-NOW] ❌ Error guardando a localStorage:', storageError)
        // Continue to Supabase even if localStorage fails
      }

      if (saveInProgressRef.current) {
        console.log('[SAVE-NOW] Skipping Supabase save: another save already in progress')
        resaveRequestedRef.current = true
        return
      }
      saveInProgressRef.current = true
      try {
        await saveUserData(saveUserId, dataToSave)
        console.log('[SAVE-NOW] ✅ Guardado inmediato exitoso para userId:', saveUserId)
        setSyncError(null)
        setLastSyncTime(Date.now())
      } catch (e) {
        console.error('[SAVE-NOW] ❌ Error en guardado inmediato:', e)
        if (document.visibilityState === 'hidden') {
          // La app pasó a segundo plano y el sistema cortó la conexión: se reintenta al volver.
          retrySaveOnVisibleRef.current = true
        } else {
          setSyncError(`Error de sincronización: ${getErrorMessage(e)}`)
        }
      } finally {
        releaseSave()
      }
    },
    [
      releaseSave,
      userId,
      guestUserId,
      activeMonth,
      conceptMap,
      learnedCategoryMap,
      currentMonth,
      countryCode,
      isPrivacyMode,
    ]
  )

  // ── Derived state ─────────────────────────────────────────────────────────
  const isViewingPast = activeMonth !== currentMonth

  // ── Acceso a datos: SIEMPRE desde monthlyHistory[activeMonth] ──────────────
  const monthData = useMemo(() => getActiveMonthData(), [getActiveMonthData])

  const income = monthData.income
  const savings = monthData.savings
  const expenses = monthData.expenses
  const extraIncomes = monthData.extraIncomes
  const pockets = monthData.pockets
  const manualBudget = monthData.manualBudget

  const spentByPocket = useMemo(() => {
    const acc: Record<string, number> = Object.fromEntries(pockets.map((p) => [p.id, 0]))
    for (const e of expenses) if (e.pocketId in acc) acc[e.pocketId] += e.amount
    return acc
  }, [expenses, pockets])

  // Conteo real de gastos por pocket (para el modal de confirmación de borrado)
  const expenseCountByPocket = useMemo(() => {
    const acc: Record<string, number> = Object.fromEntries(pockets.map((p) => [p.id, 0]))
    for (const e of expenses) if (e.pocketId in acc) acc[e.pocketId]++
    return acc
  }, [expenses, pockets])

  const extraIncomeTotal = useMemo(
    () => extraIncomes.reduce((s: number, e: ExtraIncome) => s + e.amount, 0),
    [extraIncomes]
  )

  // totalIncome = income (base) + extraIncomes (adicionales)
  const totalIncome = income + extraIncomeTotal

  // ── Carry-over: balance acumulado de meses anteriores (Phase 1) ───────────
  // Calculated, never stored. Pure function of monthlyHistory + activeMonth.
  // Los pagos de inversión se guardan aparte de monthlyHistory: se agrupan por mes
  // para que el acumulado también los descuente en meses anteriores.
  const investmentPaymentsByMonth = useMemo(() => {
    const acc: Record<string, number> = {}
    for (const p of investmentPayments) {
      const key = p.date.slice(0, 7)
      acc[key] = (acc[key] ?? 0) + p.amount
    }
    return acc
  }, [investmentPayments])

  const carryOver = useMemo(
    () => calculateCarryOver(activeMonth, monthlyHistory, investmentPaymentsByMonth),
    [activeMonth, monthlyHistory, investmentPaymentsByMonth]
  )

  // ════════════════════════════════════════════════════════════════════════════
  // FINANCIALENGINE: Calcula snapshot a partir de monthlyHistory[activeMonth]
  // ════════════════════════════════════════════════════════════════════════════
  const snapshot = useMemo(
    () =>
      calculateFinancialSnapshot({
        expenses,
        extraIncomes,
        pockets,
        // Nota: no se usa Math.max(0, ...) aquí — la tarjeta "Ingresos mensuales" en
        // BudgetScreen suma investmentPaymentsThisMonth de vuelta a snapshot.totalIncome
        // para mostrar el ingreso bruto. Si este valor se recorta a 0, esa suma ya no
        // cancela la resta y el ingreso mostrado se infla exactamente por la diferencia.
        monthlyIncome: (income ?? 0) - investmentPaymentsThisMonth,
        monthlySavings: savings,
        currentMonth: activeMonth,
        manualBudget,
        carryOver,
      }),
    [
      expenses,
      extraIncomes,
      pockets,
      income,
      savings,
      activeMonth,
      manualBudget,
      carryOver,
      investmentPaymentsThisMonth,
    ]
  )

  // ── Cumulative Savings Calculation ─────────────────────────────────────────
  const cumulativeSavings = useMemo(() => {
    const totalByYear: Record<number, number> = {}
    let grandTotal = 0

    Object.entries(monthlyHistory).forEach(([monthKey, month]) => {
      const year = parseInt(monthKey.split('-')[0])
      const totalExpenses = month.expenses?.reduce((sum, e) => sum + e.amount, 0) ?? 0
      const extraIncomeTotal = month.extraIncomes?.reduce((sum, e) => sum + e.amount, 0) ?? 0
      const totalIncome = (month.income ?? 0) + extraIncomeTotal
      const budget = month.manualBudget ?? month.pockets?.reduce((sum, p) => sum + p.budget, 0) ?? 0
      const overspent = Math.max(0, totalExpenses - budget)
      const monthSavings = Math.max(0, totalIncome - budget - overspent)

      totalByYear[year] = (totalByYear[year] ?? 0) + monthSavings
      grandTotal += monthSavings
    })

    const result = { totalByYear, total: grandTotal }
    console.log('[cumulativeSavings] 📊 Calculated:', {
      monthCount: Object.keys(monthlyHistory).length,
      totalByYear,
      grandTotal,
      result,
    })
    return result
  }, [monthlyHistory])

  // ── Sheet handlers ─────────────────────────────────────────────────────────
  const openAddSheet = useCallback(() => {
    setEditingExpense(null)
    setEditingIncome(null)
    setDefaultSheetType(null)
    setSheetOpen(true)
  }, [])
  const openEditSheet = useCallback((e: Expense) => {
    setEditingExpense(e)
    setEditingIncome(null)
    setDefaultSheetType(null)
    setSheetOpen(true)
  }, [])
  const openEditIncomeSheet = useCallback((i: ExtraIncome) => {
    setEditingIncome(i)
    setEditingExpense(null)
    setDefaultSheetType('income')
    setSheetOpen(true)
  }, [])
  const closeSheet = useCallback(() => {
    setSheetOpen(false)
    setEditingExpense(null)
    setEditingIncome(null)
    setDefaultSheetType(null)
  }, [])

  // ── Data handlers ──────────────────────────────────────────────────────────
  const handleSaveExpense = useCallback(
    (payload: ExpensePayload) => {
      const { id, ...rest } = payload
      const expenseId = id ?? createEntityId()

      // Derivar el mes destino desde la fecha del gasto (no desde activeMonth).
      // Esto garantiza que un gasto con fecha en junio se guarde en junio,
      // aunque el usuario esté viendo mayo.
      const d = new Date(rest.date)
      const targetMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`

      setMonthlyHistory((prev) => {
        let updated: typeof prev

        if (id) {
          // EDICIÓN: si la fecha cambió de mes, mover el gasto al mes correcto
          if (targetMonth !== activeMonth) {
            const sourceData = getOrCreateMonth(prev, activeMonth)
            const targetData = getOrCreateMonth(prev, targetMonth)
            updated = {
              ...prev,
              [activeMonth]: {
                ...sourceData,
                expenses: sourceData.expenses.filter((e) => e.id !== id),
              },
              [targetMonth]: {
                ...targetData,
                expenses: [...targetData.expenses, { id, ...rest }],
              },
            }
          } else {
            // Mismo mes: actualizar en el lugar
            const monthData = getOrCreateMonth(prev, targetMonth)
            updated = {
              ...prev,
              [targetMonth]: {
                ...monthData,
                expenses: monthData.expenses.map((e) => (e.id === id ? { ...e, ...rest } : e)),
              },
            }
          }
        } else {
          // NUEVO gasto: guardar en el mes que corresponde a la fecha del gasto
          const monthData = getOrCreateMonth(prev, targetMonth)
          updated = {
            ...prev,
            [targetMonth]: {
              ...monthData,
              expenses: [...monthData.expenses, { id: expenseId, ...rest }],
            },
          }
        }

        console.log('[EXPENSE] 🔷 Gasto guardado:', {
          userId: userId || guestUserId,
          concept: rest.concept,
          amount: rest.amount,
          targetMonth,
          activeMonth,
          movedMonth: targetMonth !== activeMonth,
        })
        saveNow(updated)
        return updated
      })

      const key = normalizeKey(rest.concept)
      if (key && key !== 'gasto') {
        setConceptMap((prev) => ({ ...prev, [key]: rest.pocketId }))
      }
    },
    [activeMonth, saveNow]
  )

  const automaticRecurring = useRecurringAuto({
    userId: recurring.ownerId,
    month: recurringMonth,
    rules: recurring.rules,
    expenses: monthlyHistory[recurringMonth]?.expenses,
    ready:
      hydrated &&
      !authLoading &&
      !isAuthenticating &&
      screen === 'main' &&
      recurring.autoReady &&
      checkedRecurringMonth === recurringLoadKey,
    saveExpense: handleSaveExpense,
  })

  const handleDeleteExpense = useCallback(
    (id: string) => {
      setMonthlyHistory((prev) => {
        const monthData = getOrCreateMonth(prev, activeMonth)
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            expenses: monthData.expenses.filter((e) => e.id !== id),
          },
        }
        saveNow(updated)
        return updated
      })
    },
    [activeMonth, saveNow]
  )

  const handleSwitchExpenseToIncome = useCallback(
    (expenseId: string, amount: number, note: string, date: string) => {
      setMonthlyHistory((prev) => {
        const monthData = getOrCreateMonth(prev, activeMonth)
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            expenses: monthData.expenses.filter((e) => e.id !== expenseId),
            extraIncomes: [
              ...monthData.extraIncomes,
              {
                id: createEntityId(),
                amount,
                concept: note,
                date,
                category: 'extra' as const,
              },
            ],
          },
        }
        saveNow(updated)
        return updated
      })
    },
    [activeMonth, saveNow]
  )

  const handleEditPocket = useCallback(
    (id: string, name: string, budget: number, icon?: string) => {
      const monthData = getActiveMonthData()

      // Sin validación: el usuario decide cómo asignar su presupuesto
      // El financial engine mostrará visualmente si es sostenible (status, savings, etc)
      setMonthlyHistory((prev) => {
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            pockets: monthData.pockets.map((p) =>
              p.id === id ? { ...p, name: capitalizeWords(name), budget, icon } : p
            ),
          },
        }
        saveNow(updated)
        return updated
      })
      return true
    },
    [activeMonth, getActiveMonthData, saveNow]
  )

  const handleDeletePocket = useCallback(
    (id: string) => {
      const monthData = getActiveMonthData()
      setMonthlyHistory((prev) => {
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            pockets: monthData.pockets.filter((p) => p.id !== id),
            // Reasignar a 'unassigned' en lugar de eliminar — los gastos siguen
            // contando en totalExpenses pero pierden su categoría visualmente.
            expenses: monthData.expenses.map((e) =>
              e.pocketId === id ? { ...e, pocketId: UNASSIGNED_POCKET_ID } : e
            ),
          },
        }
        saveNow(updated)
        return updated
      })
    },
    [activeMonth, getActiveMonthData, saveNow]
  )

  // Trae los bolsillos del mes anterior a un mes que quedó sin bolsillos. Solo actúa si el
  // mes activo no tiene ninguno: nunca pisa bolsillos existentes.
  const inheritablePockets = useMemo(
    () => (pockets.length === 0 ? inheritPockets(activeMonth, monthlyHistory) : []),
    [pockets, activeMonth, monthlyHistory]
  )

  const handleRestorePockets = useCallback(() => {
    setMonthlyHistory((prev) => {
      const monthData = getOrCreateMonth(prev, activeMonth)
      if (monthData.pockets.length > 0) return prev
      const restored = inheritPockets(activeMonth, prev)
      if (restored.length === 0) return prev
      const updated = { ...prev, [activeMonth]: { ...monthData, pockets: restored } }
      saveNow(updated)
      return updated
    })
  }, [activeMonth, saveNow])

  const handleAddPocket = useCallback(
    (name: string, budget: number, icon?: string) => {
      setMonthlyHistory((prev) => {
        // Un mes que aún no existe hereda los bolsillos del anterior (lib/monthRecord.ts);
        // antes nacía vacío y el bolsillo nuevo borraba visualmente a los demás.
        const monthData = getOrCreateMonth(prev, activeMonth)

        // Sin validación: el usuario decide cómo asignar su presupuesto
        // El financial engine mostrará visualmente si es sostenible
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            pockets: [
              ...monthData.pockets,
              { id: createEntityId(), name: capitalizeWords(name), budget, icon },
            ],
          },
        }
        saveNow(updated)
        return updated
      })
    },
    [activeMonth, saveNow]
  )

  const handleAddExtraIncome = useCallback(
    (amount: number, note: string, date?: string) => {
      // Derivar el mes destino desde la fecha elegida (igual que los gastos), no desde
      // activeMonth: un ingreso con fecha en abril debe guardarse en abril aunque el
      // usuario esté viendo otro mes.
      const incomeDate = date ?? new Date().toISOString()
      const d = new Date(incomeDate)
      const targetMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`

      setMonthlyHistory((prev) => {
        const monthData = getOrCreateMonth(prev, targetMonth)
        const updated = {
          ...prev,
          [targetMonth]: {
            ...monthData,
            extraIncomes: [
              ...monthData.extraIncomes,
              {
                id: createEntityId(),
                amount,
                concept: note,
                date: incomeDate,
                category: 'extra' as const,
              },
            ],
          },
        }
        saveNow(updated)
        return updated
      })
    },
    [saveNow]
  )

  const handleDeleteExtraIncome = useCallback(
    (id: string) => {
      const monthData = getActiveMonthData()
      setMonthlyHistory((prev) => {
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            extraIncomes: monthData.extraIncomes.filter((e) => e.id !== id),
          },
        }
        saveNow(updated)
        return updated
      })
      // Delete directamente en Supabase por ID para el caso en que extraIncomes
      // quede vacío y saveUserData omita el cleanup de registros obsoletos.
      if (userId) {
        supabase
          .from('extra_incomes')
          .delete()
          .eq('id', id)
          .eq('user_id', userId)
          .then(({ error }) => {
            if (error) {
              console.warn('[Supabase] ⚠️ Extra income not deleted from Supabase:', error.message)
            }
          })
      }
    },
    [activeMonth, getActiveMonthData, saveNow, userId]
  )

  const handleUpdateExtraIncome = useCallback(
    (id: string, amount: number, note: string, date: string) => {
      const monthData = getActiveMonthData()
      setMonthlyHistory((prev) => {
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            extraIncomes: monthData.extraIncomes.map((e) =>
              e.id === id ? { ...e, amount, concept: note, date } : e
            ),
          },
        }
        saveNow(updated)
        return updated
      })
    },
    [activeMonth, getActiveMonthData, saveNow]
  )

  const handleClearData = useCallback(() => {
    if (!userId) return

    // 1. Limpiar localStorage inmediatamente
    const userStorageKey = `${STORAGE_KEY}_${userId}`
    localStorage.removeItem(userStorageKey)
    localStorage.removeItem(`${ONBOARDING_FLAG}_${userId}`)

    // 2. Resetear estado React y volver a onboarding
    setConceptMap({})
    setLearnedCategoryMap({})
    dataLoadedRef.current = false
    const thisMonth = getCurrentMonth()
    setCurrentMonth(thisMonth)
    setActiveMonth(thisMonth)
    setMonthlyHistory({
      [thisMonth]: getDefaultMonthRecord(),
    })
    setScreen('onboarding')

    // 3. Borrar datos en Supabase en segundo plano (no bloquea la UI)
    deleteAllUserData(userId).catch((err) => {
      console.error('[handleClearData] Error borrando Supabase:', err)
    })
  }, [userId])

  // ── Eliminar cuenta ───────────────────────────────────────────────────────
  // Llama al API Route que borra todos los datos del usuario en Supabase y su
  // cuenta de auth. userId se deriva exclusivamente del JWT validado en el servidor.
  // Tras el éxito: limpia localStorage, llama a logOut() → SIGNED_OUT → 'login'.
  const handleDeleteAccount = useCallback(async () => {
    if (!userId) return

    // 1. Obtener access_token de la sesión activa
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (!session?.access_token) {
      throw new Error('Sesión expirada. Vuelve a iniciar sesión e intenta de nuevo.')
    }

    // 2. Llamar al API Route — borrado completo en Supabase
    const response = await fetch('/api/delete-account', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
    })

    const result: { success: boolean; failedStep?: string } = await response.json()
    if (!result.success) {
      throw new Error(
        `Error al eliminar la cuenta (${result.failedStep ?? 'unknown'}). Intenta de nuevo.`
      )
    }

    // 3. Limpiar localStorage — claves user-scoped
    localStorage.removeItem(`${STORAGE_KEY}_${userId}`)
    localStorage.removeItem(`${ONBOARDING_FLAG}_${userId}`)
    localStorage.removeItem(`${APRIL_RESTORED_FLAG}_${userId}`)

    // 4. Limpiar localStorage — claves globales
    localStorage.removeItem('tranquilo_profile')
    localStorage.removeItem('explicitly_signed_out')
    localStorage.removeItem('signing_in_with_google')

    // 5. Cerrar sesión → SIGNED_OUT dispara el listener → navega a 'login'
    //    logOut() también genera un nuevo guest_id y activa el guard de Android
    await logOut()
  }, [userId])

  const handleChangeCountry = useCallback((code: CountryCode) => {
    setCountryCode(code)
  }, [])

  // ── CAMBIO DE MES: cargar desde Supabase si el mes no está en memoria ────────
  // CRITICAL: Primero intentamos cargar desde Supabase para no perder gastos
  // históricos que no estén en el estado React (ej: datos importados externamente
  // o meses cargados en una sesión anterior que no se persistieron en localStorage).
  // Si NO usáramos Supabase primero, el auto-save borraría los gastos del mes al
  // guardar el mes vacío que crearíamos localmente.
  const handleChangeMonth = useCallback(
    (newMonth: string) => {
      setActiveMonth(newMonth)

      // Si el mes ya existe en memoria CON datos reales, no consultar Supabase.
      // Si existe pero está vacío (creado como placeholder), sí hay que consultar
      // porque puede haber gastos en Supabase que no se cargaron.
      const existingRecord = monthlyHistory[newMonth]
      const hasRealData =
        existingRecord &&
        (existingRecord.expenses.length > 0 ||
          existingRecord.extraIncomes.length > 0 ||
          existingRecord.income > 0 ||
          // Presupuestos de bolsillos editados también son "datos reales".
          // Sin esto, navegar a un mes con solo presupuestos editados (sin gastos ni ingresos)
          // provoca una recarga de Supabase que puede sobrescribir los bolsillos con la
          // versión anterior si saveNow todavía no terminó de escribir en localStorage.
          existingRecord.pockets?.some((p) => p.budget > 0))
      if (hasRealData) {
        return
      }

      const saveUserId = userId || guestUserId

      // Helper: crear mes vacío heredando bolsillos del mes anterior
      const createEmptyMonth = () => {
        const previousPockets = inheritPockets(newMonth, monthlyHistory)

        setMonthlyHistory((prev) => ({
          ...prev,
          [newMonth]: {
            income: 0,
            savings: 0,
            expenses: [],
            extraIncomes: [],
            // Heredar pockets completos (nombres, íconos y presupuestos) del mes anterior,
            // tal cual — copia exacta. Sin fallback a defaults: si el usuario eliminó
            // bolsillos, el mes nuevo respeta esa decisión (regla 5).
            pockets: previousPockets,
          },
        }))
        console.log(`[handleChangeMonth] Creado ${newMonth} vacío (sin datos en Supabase)`)
      }

      if (saveUserId) {
        // ── Resolver pockets para el mes navegado ──────────────────────────────────
        // NEVER use the global Supabase 'pockets' table here: that table is global
        // (no per-month column) and always reflects the LAST SAVED month's budgets.
        // Querying it for April when May was just saved would give April the wrong budgets.
        //
        // Priority:
        //   1. Per-month pockets from localStorage (exact per-month budgets).
        //   2. Previous-month inheritance (same logic as createEmptyMonth).
        //   3. Sin mes anterior: array vacío (nunca sembrar defaults).
        let lsMonthPockets: Pocket[] | null = null
        try {
          const lsRaw = localStorage.getItem(`${STORAGE_KEY}_${saveUserId}`)
          const lsData: StoredData | null = lsRaw ? JSON.parse(lsRaw) : null
          const pocketsFromLs = lsData?.monthlyHistory?.[newMonth]?.pockets
          if (Array.isArray(pocketsFromLs) && pocketsFromLs.length > 0) {
            lsMonthPockets = pocketsFromLs as Pocket[]
          }
        } catch {
          // Ignore localStorage parse errors — fall through to inheritance
        }

        // Previous-month inheritance fallback (same logic as createEmptyMonth)
        const inheritedPockets: Pocket[] = inheritPockets(newMonth, monthlyHistory)

        // Intentar cargar el mes desde Supabase ANTES de crear uno vacío.
        // Mientras se carga, el mes NO está en monthlyHistory → el auto-save no lo toca.
        Promise.all([
          supabase
            .from('monthly_records')
            .select('*')
            .eq('user_id', saveUserId)
            .eq('month', newMonth)
            .single(),
          supabase.from('expenses').select('*').eq('user_id', saveUserId).eq('month', newMonth),
        ])
          .then(([{ data: mr, error: mrErr }, { data: exps }]) => {
            if (mr && !mrErr) {
              // Mes encontrado en Supabase → cargarlo con gastos reales.
              // Pockets: pockets_data de Supabase (per-month) → localStorage → herencia → fallback.
              let dbPockets: Pocket[] | null = null
              if (mr.pockets_data) {
                try {
                  dbPockets = JSON.parse(mr.pockets_data)
                } catch {
                  // fall through
                }
              }
              // Un mes guardado sin bolsillos ('[]') nació roto: se completa con los heredados.
              const resolvedPockets: Pocket[] =
                dbPockets && dbPockets.length > 0 ? dbPockets : (lsMonthPockets ?? inheritedPockets)

              const monthRecord: MonthRecord = {
                income: mr.income,
                savings: mr.savings,
                expenses: (exps || []).map((e) => ({
                  id: e.id,
                  date: e.date,
                  amount: e.amount,
                  concept: e.concept,
                  pocketId: e.pocket_id,
                })),
                extraIncomes: [],
                pockets: resolvedPockets,
                manualBudget: mr.manual_budget ?? undefined,
              }

              // Normalizar y reparar (pocket IDs, expense pocketIds, deduplicación)
              const repairedRecord = repairMonthRecord(monthRecord)
              console.log(
                `[handleChangeMonth] Cargado ${newMonth} desde Supabase: ${repairedRecord.expenses.length} gastos`
              )

              setMonthlyHistory((prev) => ({
                ...prev,
                [newMonth]: repairedRecord,
              }))
            } else {
              // No hay datos en Supabase para este mes → crear vacío
              createEmptyMonth()
            }
          })
          .catch((err) => {
            console.warn(
              '[handleChangeMonth] Error cargando desde Supabase, creando mes vacío:',
              err
            )
            createEmptyMonth()
          })

        // No crear mes vacío todavía — esperar respuesta de Supabase
        return
      }

      // Sin userId (modo sin conexión) → crear vacío directamente
      createEmptyMonth()
    },
    [monthlyHistory, userId, guestUserId]
  )

  const handleSetIncome = useCallback(
    (newIncome: number) => {
      const monthData = getActiveMonthData()
      setMonthlyHistory((prev) => ({
        ...prev,
        [activeMonth]: {
          ...monthData,
          income: newIncome,
        },
      }))
    },
    [activeMonth, getActiveMonthData]
  )

  const handleSetSavings = useCallback(
    (newSavings: number) => {
      const monthData = getActiveMonthData()
      setMonthlyHistory((prev) => ({
        ...prev,
        [activeMonth]: {
          ...monthData,
          savings: newSavings,
        },
      }))
    },
    [activeMonth, getActiveMonthData]
  )

  const handleSetManualBudget = useCallback(
    (newBudget: number) => {
      console.log(
        `[BUDGET] handleSetManualBudget called: month=${activeMonth}, newBudget=${newBudget}`
      )
      const monthData = getActiveMonthData()
      setMonthlyHistory((prev) => {
        const updated = {
          ...prev,
          [activeMonth]: {
            ...monthData,
            manualBudget: newBudget > 0 ? newBudget : undefined,
          },
        }
        console.log(`[BUDGET] monthlyHistory updated:`, updated[activeMonth])
        return updated
      })
    },
    [activeMonth, getActiveMonthData]
  )

  const handleTogglePrivacy = useCallback(() => {
    setIsPrivacyMode((prev) => !prev)
  }, [])

  const handleSaveProfile = useCallback(
    async (newProfile: import('../lib/types').UserProfile) => {
      console.log('[page.tsx] 🔵 handleSaveProfile called:', {
        nombre: newProfile.nombre,
        email: newProfile.email,
        userId: userId || guestUserId,
      })
      setProfileData(newProfile)
      const saveUserId = userId || guestUserId
      if (!saveUserId) {
        console.warn('[page.tsx] ⚠️ No userId/guestUserId available')
        return
      }
      // Solo guarda profile_data — no toca gastos ni movimientos
      try {
        console.log('[page.tsx] 🔵 Calling saveProfileData with userId:', saveUserId)
        await saveProfileData(saveUserId, newProfile)
        console.log('[page.tsx] ✅ Profile saved successfully')
      } catch (e) {
        console.error('[PROFILE] ❌ Error saving profile to Supabase:', e)
      }
    },
    [userId, guestUserId]
  )

  const handleLogOut = useCallback(async () => {
    try {
      await logOut()
      // Auth state listener will handle clearing state and showing login screen
    } catch (error) {
      console.error('Error logging out:', error)
      alert('Error logging out. Please try again.')
    }
  }, [])

  const handleGuestMode = useCallback(() => {
    // Check if component is still mounted before updating state
    if (!isMountedRef.current) return

    // Generate or retrieve guest UUID
    let guest = localStorage.getItem('guest_id')
    if (!guest) {
      guest = generateGuestUserId()
      localStorage.setItem('guest_id', guest)
    }

    // IMPORTANT: We must update all state synchronously here to avoid race conditions
    // where OnboardingScreen renders before guestUserId is set
    setGuestUserId(guest)

    // Check if user has onboarded before
    const onboardingKey = `${ONBOARDING_FLAG}_${guest}`
    const hasOnboarded = localStorage.getItem(onboardingKey) === 'true'

    if (hasOnboarded) {
      setScreen('main')
    } else {
      // IMPORTANT: Only show onboarding AFTER guestUserId is committed to state
      // But since setGuestUserId is async, we need to pass the guest ID to handlers
      // that depend on it. The guest ID is now in localStorage and can be retrieved.
      setScreen('onboarding')
    }

    setAuthLoading(false)
    setHydrated(true)
  }, [])

  const handleOnboardingComplete = useCallback(
    async (code: CountryCode, budget: number, incomeValue: number, aprilData?: MonthRecord) => {
      // requireUserId() GARANTIZA un string válido (auth, guest existente, o nuevo guest)
      const currentUserId: string = await requireUserId()

      // PROTECCIÓN: la bienvenida solo es para cuentas sin datos. Una cuenta que ya tiene meses
      // en la nube (p. ej. al iniciar sesión en un celular nuevo, que no tiene la marca local de
      // bienvenida) NUNCA se sobrescribe con los bolsillos de arranque. Si ya hay datos, se marca
      // la bienvenida como hecha y se recarga para cargar lo guardado. Si no se puede comprobar,
      // no se escribe nada.
      if (userId) {
        const account = await checkAccountData(currentUserId)
        if (account === 'has-data') {
          localStorage.setItem(`${ONBOARDING_FLAG}_${currentUserId}`, 'true')
          window.location.reload()
          return
        }
        if (account === 'unknown') {
          setOnboardingError(
            'No pudimos revisar tu cuenta. Revisa tu conexión e inténtalo de nuevo.'
          )
          return
        }
      }

      // Mark onboarding as complete for this user
      localStorage.setItem(`${ONBOARDING_FLAG}_${currentUserId}`, 'true')

      setCountryCode(code)

      const thisMonth = getCurrentMonth()
      setCurrentMonth(thisMonth)

      // Calcular savings desde budget: savings = income - budget
      let savings = 0
      if (incomeValue > 0 && budget > 0) {
        savings = Math.max(0, incomeValue - budget)
      }

      // Build monthlyHistory with April (from CSV if provided) and current month
      const history: Record<string, MonthRecord> = {}

      // Add April with CSV data if provided, otherwise empty
      if (aprilData) {
        history['2026-04'] = {
          income: 0, // April is historical, no income tracking
          savings: 0,
          expenses: aprilData.expenses,
          extraIncomes: aprilData.extraIncomes,
          pockets: aprilData.pockets,
          manualBudget: undefined,
        }
      }

      // Bolsillos de arranque: 3 bolsillos con regla 50/30/20 aplicada al
      // PRESUPUESTO del usuario (no al ingreso). El usuario definió cuánto
      // planea gastar — ese es el total a distribuir entre bolsillos.
      // Fallback: si no hay presupuesto, se usa el ingreso; si tampoco hay
      // ingreso, 3 bolsillos en $0.
      const budgetBase = budget > 0 ? budget : incomeValue
      const starterPockets = generateStarterPockets(budgetBase)
      const initialPockets =
        starterPockets.length > 0
          ? starterPockets
          : [
              { id: 'hogar', name: 'Hogar', icon: '🏠', budget: 0 },
              { id: 'recreacion', name: 'Recreación', icon: '🎮', budget: 0 },
              { id: 'reserva', name: 'Reserva', icon: '🪙', budget: 0 },
            ]

      history[thisMonth] = {
        income: incomeValue,
        savings,
        expenses: [],
        extraIncomes: [],
        pockets: initialPockets,
        manualBudget: undefined,
      }

      setMonthlyHistory(history)
      // Mark data as loaded so auto-save will work and avoid race conditions
      dataLoadedRef.current = true
      setRecurringDataOwner(currentUserId)

      // Build and save complete user data to Supabase
      const initialData: StoredData = {
        monthlyHistory: history,
        pockets: initialPockets,
        monthlyIncome: incomeValue,
        monthlySavings: savings,
        expenses: [],
        extraIncomes: [],
        conceptMap: {},
        learnedCategoryMap: {},
        countryCode: code,
        isPrivacyMode: false,
        currentMonth: thisMonth,
      }

      // Save to Supabase and localStorage
      // Guardado bajo el mismo mutex saveInProgressRef que usan AUTO-SAVE, AUTH-SAVE,
      // VISIBILITY y SAVE-NOW: sin este guard, un doble-tap en "Confirmar y empezar"
      // dispara dos llamadas casi simultáneas a saveUserData() para un usuario que
      // todavía no tiene fila en "users", y ambas —más el efecto AUTH-SAVE, que se
      // dispara en paralelo por el mismo cambio de estado— pueden chocar entre sí al
      // intentar crear esa fila al mismo tiempo, violando el unique de email.
      if (saveInProgressRef.current) {
        console.log('[onboarding] Skipping Supabase save: another save already in progress')
      } else {
        saveInProgressRef.current = true
        saveUserData(currentUserId, initialData)
          .catch((err) => {
            console.error('[onboarding] Error saving to Supabase:', err)
          })
          .finally(releaseSave)
      }

      const storageKey = `${STORAGE_KEY}_${currentUserId}`
      localStorage.setItem(storageKey, JSON.stringify(initialData))

      // Always show current month after onboarding
      setActiveMonth(thisMonth)

      setScreen('main')
    },
    [userId, guestUserId, releaseSave]
  )

  // ── Show recovery screen for data restoration ──────────────────────────────
  if (screen === 'recovery' && userId) {
    return (
      <RecoveryScreen
        userId={userId}
        onRestored={() => {
          // After restoration, show onboarding or main
          const hasOnboarded = localStorage.getItem(`hasOnboarded_${userId}`) === 'true'
          setScreen(hasOnboarded ? 'main' : 'onboarding')
        }}
      />
    )
  }

  // ── Wait for hydration ─────────────────────────────────────────────────────
  if (!hydrated || authLoading)
    return (
      <div
        style={{
          background: 'linear-gradient(160deg, #042F2E 0%, #0D6259 60%, #0891B2 100%)',
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Decorative circles */}
        <div
          style={{
            position: 'absolute',
            top: '-50%',
            right: '-10%',
            width: '300px',
            height: '300px',
            borderRadius: '50%',
            background: 'rgba(255,255,255,0.05)',
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: '-30%',
            left: '-5%',
            width: '200px',
            height: '200px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(103,232,249,.10) 0%, transparent 70%)',
            pointerEvents: 'none',
          }}
        />

        {/* Logo */}
        <div
          style={{
            width: '80px',
            height: '80px',
            borderRadius: '24px',
            background: 'rgba(255,255,255,0.15)',
            border: '2px solid rgba(255,255,255,0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '40px',
            position: 'relative',
            zIndex: 10,
            overflow: 'hidden',
          }}
        >
          <img
            src="/logo-ui.png"
            alt="Tranquilo"
            style={{
              width: '60px',
              height: '60px',
              objectFit: 'contain',
            }}
          />
        </div>

        {/* Skeleton loaders */}
        <div
          style={{
            width: '100%',
            maxWidth: '380px',
            position: 'relative',
            zIndex: 10,
          }}
        >
          {/* Header skeleton */}
          <div
            style={{
              background: 'rgba(255,255,255,0.08)',
              borderRadius: '16px',
              padding: '24px',
              marginBottom: '24px',
            }}
          >
            {/* Avatar + Name */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                marginBottom: '20px',
              }}
            >
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,0.12)',
                  animation: 'pulse 2s infinite',
                }}
              />
              <div style={{ flex: 1 }}>
                <div
                  style={{
                    height: '16px',
                    background: 'rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    marginBottom: '8px',
                    animation: 'pulse 2s infinite',
                  }}
                />
                <div
                  style={{
                    height: '12px',
                    background: 'rgba(255,255,255,0.08)',
                    borderRadius: '6px',
                    width: '70%',
                    animation: 'pulse 2s infinite',
                  }}
                />
              </div>
            </div>

            {/* Badge skeleton */}
            <div
              style={{
                height: '28px',
                background: 'rgba(255,255,255,0.12)',
                borderRadius: '12px',
                width: '140px',
                marginBottom: '16px',
                animation: 'pulse 2s infinite',
              }}
            />

            {/* Health indicator skeleton */}
            <div
              style={{
                height: '40px',
                background: 'rgba(255,255,255,0.12)',
                borderRadius: '12px',
                marginBottom: '16px',
                animation: 'pulse 2s infinite',
              }}
            />

            {/* 4 Metrics skeleton */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '12px',
              }}
            >
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  style={{
                    height: '70px',
                    background: 'rgba(255,255,255,0.08)',
                    borderRadius: '10px',
                    animation: `pulse 2s infinite`,
                    animationDelay: `${i * 0.1}s`,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Content skeleton */}
          {[1, 2, 3].map((section) => (
            <div key={section} style={{ marginBottom: '20px' }}>
              {/* Section header */}
              <div
                style={{
                  height: '12px',
                  background: 'rgba(255,255,255,0.1)',
                  borderRadius: '6px',
                  width: '100px',
                  marginBottom: '12px',
                  animation: 'pulse 2s infinite',
                }}
              />

              {/* Card skeleton */}
              <div
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  borderRadius: '12px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    height: '14px',
                    background: 'rgba(255,255,255,0.12)',
                    borderRadius: '6px',
                    width: '60%',
                    animation: 'pulse 2s infinite',
                  }}
                />
                <div
                  style={{
                    height: '12px',
                    background: 'rgba(255,255,255,0.08)',
                    borderRadius: '6px',
                    animation: 'pulse 2s infinite',
                  }}
                />
                <div
                  style={{
                    height: '12px',
                    background: 'rgba(255,255,255,0.08)',
                    borderRadius: '6px',
                    width: '80%',
                    animation: 'pulse 2s infinite',
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Loading text */}
        <div
          style={{
            position: 'absolute',
            bottom: '40px',
            color: 'rgba(255,255,255,0.6)',
            fontSize: '12px',
            textAlign: 'center',
          }}
        >
          <p>Tranquilo</p>
          <p style={{ fontSize: '10px', marginTop: '4px', opacity: 0.7 }}>Cargando...</p>
        </div>

        <style>{`
        @keyframes pulse {
          0%, 100% {
            opacity: 0.6;
          }
          50% {
            opacity: 0.3;
          }
        }
      `}</style>
      </div>
    )

  // ── Show login screen ────────────────────────────────────────────────────
  if (screen === 'login') {
    return <WelcomeScreen onLoginSuccess={() => {}} onGuestMode={handleGuestMode} />
  }

  // ── Onboarding ────────────────────────────────────────────────────────────
  if (screen === 'onboarding') {
    return (
      <OnboardingScreen
        config={config}
        onComplete={handleOnboardingComplete}
        externalError={onboardingError}
      />
    )
  }

  // ── Main app ──────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen" style={{ background: DS.bg }}>
      {(syncError || automaticRecurring.notice) && (
        <div
          role={syncError ? 'alert' : 'status'}
          className={`fixed top-0 left-0 right-0 z-50 ${syncError ? 'bg-red-500' : 'bg-teal-800'} text-white px-4 py-2 text-sm flex items-center justify-between`}
        >
          <span>{syncError ? `❌ ${syncError}` : automaticRecurring.notice}</span>
          <button
            onClick={syncError ? () => setSyncError(null) : automaticRecurring.dismiss}
            aria-label="Cerrar aviso"
            className="text-white/80 hover:text-white font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Syncing Indicator */}
      {isSyncing && (
        <div className="fixed bottom-20 right-4 z-40 bg-blue-500 text-white px-3 py-2 rounded-lg text-xs flex items-center gap-2">
          <span className="inline-block w-2 h-2 bg-white rounded-full animate-pulse" />
          Sincronizando...
        </div>
      )}

      {/* Last Sync Time */}
      {lastSyncTime && !syncError && (
        <div className="fixed bottom-20 left-4 z-40 text-xs text-slate-500">
          ✓ Sync: {new Date(lastSyncTime).toLocaleTimeString()}
        </div>
      )}

      <div className="max-w-md mx-auto pb-24 min-h-screen">
        {activeTab === 'inicio' && (
          <DashboardScreen
            snapshot={snapshot}
            expenses={expenses}
            pockets={pockets}
            spentByPocket={spentByPocket}
            monthlyHistory={monthlyHistory}
            config={config}
            activeMonth={activeMonth}
            realCurrentMonth={currentMonth}
            onChangeMonth={handleChangeMonth}
            onAdd={openAddSheet}
            isPrivacyMode={isPrivacyMode}
            onTogglePrivacy={handleTogglePrivacy}
            userId={userId || guestUserId}
            isAuthenticated={!!userId}
            onRequestLogin={() => setScreen('login')}
            onExportCSV={() => setExportOpen(true)}
          />
        )}
        {activeTab === 'movimientos' && (
          <TransactionsScreen
            expenses={expenses}
            extraIncomes={extraIncomes}
            pockets={pockets}
            config={config}
            activeMonth={activeMonth}
            realCurrentMonth={currentMonth}
            onChangeMonth={handleChangeMonth}
            onAdd={openAddSheet}
            onEdit={openEditSheet}
            onDelete={handleDeleteExpense}
            onEditIncome={openEditIncomeSheet}
            onDeleteExtraIncome={handleDeleteExtraIncome}
            isPrivacyMode={isPrivacyMode}
          />
        )}
        {activeTab === 'presupuesto' && (
          <BudgetScreen
            snapshot={snapshot}
            expenses={expenses}
            pockets={pockets}
            monthlyHistory={monthlyHistory}
            spentByPocket={spentByPocket}
            expenseCountByPocket={expenseCountByPocket}
            config={config}
            activeMonth={activeMonth}
            realCurrentMonth={currentMonth}
            onChangeMonth={handleChangeMonth}
            onSetIncome={handleSetIncome}
            onSetSavings={handleSetSavings}
            onSetManualBudget={handleSetManualBudget}
            manualBudget={manualBudget}
            onEditPocket={handleEditPocket}
            onDeletePocket={handleDeletePocket}
            onAddPocket={handleAddPocket}
            inheritablePocketCount={inheritablePockets.length}
            onRestorePockets={handleRestorePockets}
            isViewingPast={isViewingPast}
            isPrivacyMode={isPrivacyMode}
            cumulativeSavings={cumulativeSavings}
            investmentPaymentsThisMonth={investmentPaymentsThisMonth}
            grossIncome={income ?? 0}
            plannedSavings={savings ?? 0}
            investments={investments}
            investmentPayments={investmentPayments}
            recurring={recurring}
            commitments={commitments}
            onSaveExpense={handleSaveExpense}
          />
        )}
        {activeTab === 'inversiones' && (
          <InvestmentsScreen
            investments={investments}
            payments={investmentPayments}
            addInvestment={addInvestment}
            updateInvestment={updateInvestment}
            deleteInvestment={deleteInvestment}
            addPayment={addPayment}
            updatePayment={updatePayment}
            removePayment={removePayment}
            config={config}
            isPrivacyMode={isPrivacyMode}
          />
        )}
        {activeTab === 'perfil' && (
          <ProfileScreen
            config={config}
            onClearData={handleClearData}
            isPrivacyMode={isPrivacyMode}
            onTogglePrivacy={handleTogglePrivacy}
            userEmail={userEmail ?? undefined}
            onLogOut={handleLogOut}
            profileData={profileData}
            onSaveProfile={handleSaveProfile}
            userId={userId || guestUserId}
            isAuthenticated={!!userId}
            onRequestLogin={() => setScreen('login')}
            onDeleteAccount={handleDeleteAccount}
            onExportCSV={() => setExportOpen(true)}
          />
        )}
      </div>

      <BottomNavigation active={activeTab} onChange={setActiveTab} />

      <AddExpenseSheet
        isOpen={sheetOpen}
        editingExpense={editingExpense}
        editingIncome={editingIncome}
        pockets={pockets}
        conceptMap={conceptMap}
        learnedCategoryMap={learnedCategoryMap}
        setLearnedCategoryMap={setLearnedCategoryMap}
        config={config}
        defaultType={defaultSheetType ?? undefined}
        onSave={handleSaveExpense}
        onSaveIncome={handleAddExtraIncome}
        onUpdateIncome={handleUpdateExtraIncome}
        onSwitchToIncome={handleSwitchExpenseToIncome}
        onClose={closeSheet}
      />

      {exportOpen && (
        <ExportSheet
          source={{
            history: monthlyHistory,
            investments,
            payments: investmentPayments,
            rules: recurring.rules,
          }}
          onClose={() => setExportOpen(false)}
        />
      )}

      <OfflineIndicator />
    </div>
  )
}
// Trigger Vercel redeploy
