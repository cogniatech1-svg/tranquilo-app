import { useMemo, useState, useEffect } from 'react'
import { TransactionItem } from '../components/TransactionItem'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Icon } from '../components/ui/Icon'
import { Card } from '../components/ui/Card'
import { ProgressBar } from '../components/ui/ProgressBar'
import { maskMoney, getPocketIcon, getPocketPalette } from '../lib/config'
import type { CountryConfig } from '../lib/config'
import type { CalmState, Expense, MonthRecord, Pocket } from '../lib/types'
import type { FinancialSnapshot } from '../lib/financialEngine'
import { generateInsights, parseDateString, type InsightKind } from '../lib/insightsEngine'

const STATUS_CONFIG: Record<CalmState, { dot: string; label: string }> = {
  tranquilo: { dot: '#4ADE80', label: 'Vas bien' },
  ajustado: { dot: '#FBB040', label: 'Vas un poco por encima' },
  riesgo: { dot: '#F87171', label: 'Estás gastando demasiado rápido' },
  neutral: { dot: '#4ADE80', label: 'Vas bien' },
}

const KIND_STYLE: Record<InsightKind, { border: string; bg: string; action: string }> = {
  warning: { border: '#EF4444', bg: '#FFF5F5', action: '#B91C1C' },
  positive: { border: '#22C55E', bg: '#F0FDF4', action: '#15803D' },
  info: { border: '#0EA5E9', bg: '#F0F9FF', action: '#0369A1' },
}

interface Props {
  snapshot: FinancialSnapshot // ÚNICA FUENTE DE VERDAD
  expenses: Expense[]
  pockets: Pocket[]
  spentByPocket: Record<string, number>
  monthlyHistory: Record<string, MonthRecord>
  config: CountryConfig
  activeMonth: string
  realCurrentMonth: string
  onChangeMonth: (m: string) => void
  onAdd: () => void
  isPrivacyMode: boolean
  onTogglePrivacy: () => void
  userId?: string | null // Para sincronización Supabase Realtime
  isAuthenticated?: boolean // True si usuario autenticado, false si guest
  onRequestLogin?: () => void // Para navegar a login desde guest mode
  /** Exporta todos los datos como CSV desde el estado en memoria (no localStorage) */
  onExportCSV?: () => void
}

export function DashboardScreen({
  snapshot,
  expenses,
  pockets,
  spentByPocket,
  monthlyHistory,
  config,
  activeMonth,
  realCurrentMonth,
  onChangeMonth,
  onAdd,
  isPrivacyMode,
  onTogglePrivacy,
  userId,
  isAuthenticated,
  onRequestLogin,
  onExportCSV,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [syncMenuOpen, setSyncMenuOpen] = useState(false)
  const [expandedPocket, setExpandedPocket] = useState<string | null>(null)
  const mm = (n: number) => maskMoney(n, config, isPrivacyMode)

  // USAR snapshot en lugar de cálculos locales
  const {
    totalIncome,
    totalExpenses: totalSpent,
    budget: monthlyBudget,
    remaining,
    status: calmState,
    day,
    daysInMonth,
  } = snapshot

  // Skeleton loading effect
  useEffect(() => {
    const timer = setTimeout(() => setIsLoading(false), 300)
    return () => clearTimeout(timer)
  }, [])

  const handleExportCSV = () => {
    // Delega al handler del padre (page.tsx) que lee desde el estado en memoria,
    // no desde localStorage, garantizando datos siempre actualizados.
    onExportCSV?.()
    setMenuOpen(false)
  }
  const isViewingPast = activeMonth !== realCurrentMonth
  const today = useMemo(() => new Date(), [])

  // Derivados de snapshot para cálculos secundarios
  const calendarRate = snapshot.day / snapshot.daysInMonth
  const effectiveBudget = monthlyBudget > 0 ? monthlyBudget : totalIncome

  const activePockets = pockets.filter((p) => (spentByPocket[p.id] ?? 0) > 0 || p.budget > 0)
  const recentExpenses = useMemo(
    () => [...expenses].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
    [expenses]
  )

  const dateLabel = today.toLocaleDateString(config.locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  const { primary: primaryInsight, secondary: secondaryInsights } = useMemo(
    () => generateInsights(snapshot, expenses, pockets, spentByPocket, monthlyHistory, config),
    [snapshot, expenses, pockets, spentByPocket, monthlyHistory, config]
  )

  return (
    <div className="pb-8">
      {/* ── Hero Card ────────────────────────────────────────────────────── */}
      {isLoading ? (
        // Skeleton Hero Card
        <div
          className="rounded-b-[2.5rem] px-5 pt-12 pb-8 overflow-hidden relative"
          style={{
            background: 'linear-gradient(135deg, #0D6259 0%, #0891B2 100%)',
            boxShadow: '0 8px 40px rgba(4,47,46,.30)',
          }}
        >
          <div className="space-y-4">
            {/* Date skeleton */}
            <div className="flex justify-between items-center mb-8">
              <div className="h-3 w-24 bg-white/20 rounded animate-pulse" />
              <div className="h-10 w-10 bg-white/20 rounded-2xl animate-pulse" />
            </div>
            {/* Status skeleton */}
            <div className="h-4 w-32 bg-white/20 rounded animate-pulse mb-4" />
            {/* Main number skeleton */}
            <div className="h-16 w-48 bg-white/20 rounded animate-pulse mb-2" />
            {/* Context skeleton */}
            <div className="h-4 w-40 bg-white/20 rounded animate-pulse mb-4" />
            {/* Progress bar skeleton */}
            <div className="h-3 w-full bg-white/10 rounded-full animate-pulse" />
          </div>
        </div>
      ) : (
        <div
          className="rounded-b-[2.5rem] px-5 pt-12 pb-8 overflow-hidden relative transition-all duration-500"
          style={{
            background:
              calmState === 'green'
                ? 'linear-gradient(150deg, #0A1628 0%, #0D6259 48%, #0891B2 100%)' // tranquilo
                : calmState === 'yellow'
                  ? 'linear-gradient(150deg, #1C0F00 0%, #A05209 50%, #F0C040 100%)' // ajustado
                  : 'linear-gradient(150deg, #2D0A0A 0%, #B02020 50%, #F87171 100%)', // riesgo (red)
            boxShadow: '0 8px 40px rgba(4,47,46,.30)',
          }}
        >
          <div className="absolute -top-20 -right-20 w-60 h-60 rounded-full bg-white/8 pointer-events-none" />
          <div
            className="absolute bottom-0 -left-12 w-48 h-48 rounded-full pointer-events-none"
            style={{
              background: 'radial-gradient(circle, rgba(103,232,249,.15) 0%, transparent 70%)',
            }}
          />

          {/* Top row */}
          <div className="flex items-center justify-between mb-8 relative">
            <div className="flex flex-col gap-1">
              <p className="text-[11px] text-white/70 font-medium">
                {dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}
              </p>
            </div>

            {/* + Nuevo gasto / ☰ Menu button */}
            <div className="relative flex items-center gap-2">
              <button
                aria-label="Nuevo movimiento"
                onClick={onAdd}
                className="w-11 h-11 bg-white/20 hover:bg-white/30 active:scale-95 rounded-2xl flex items-center justify-center text-white transition-all border border-white/20"
                style={{ backdropFilter: 'blur(4px)' }}
              >
                <Icon name="plus" size={20} />
              </button>
              <button
                aria-label="Menú"
                onClick={() => setMenuOpen((o) => !o)}
                className="w-11 h-11 bg-white/20 hover:bg-white/30 active:scale-95 rounded-2xl flex items-center justify-center text-white transition-all border border-white/20"
                style={{ backdropFilter: 'blur(4px)' }}
              >
                <Icon name="menu" size={20} />
              </button>

              {menuOpen && (
                <>
                  {/* Overlay to close menu */}
                  <div
                    className="fixed inset-0 z-30 opacity-0 transition-opacity duration-150"
                    onClick={() => setMenuOpen(false)}
                  />
                  {/* Dropdown panel */}
                  <div
                    className="fixed bg-white rounded-2xl z-40 overflow-hidden opacity-100 transition-opacity duration-200"
                    style={{
                      width: 260,
                      top: '80px',
                      right: '20px',
                      boxShadow: '0 8px 32px rgba(15,23,42,.18)',
                    }}
                  >
                    {/* Exportar datos */}
                    <button
                      onClick={handleExportCSV}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-left border-b border-slate-100 hover:bg-slate-50 transition-colors"
                    >
                      <span className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                        <span className="text-base">📥</span>
                        Exportar datos
                      </span>
                      <Icon name="chevron" size={14} className="text-slate-300" />
                    </button>

                    {/* Ocultar montos toggle */}
                    <div className="px-4 py-3.5 flex items-center justify-between border-b border-slate-100">
                      <div>
                        <p className="text-sm font-semibold text-slate-800">Ocultar montos</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">Privacidad</p>
                      </div>
                      <button
                        aria-label={isPrivacyMode ? 'Mostrar montos' : 'Ocultar montos'}
                        onClick={() => {
                          onTogglePrivacy()
                          setMenuOpen(false)
                        }}
                        className={`w-11 h-6 rounded-full relative transition-colors duration-200 shrink-0 ${
                          isPrivacyMode ? 'bg-teal-500' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${
                            isPrivacyMode ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Iniciar sesión (solo para guests) */}
                    {!isAuthenticated && onRequestLogin && (
                      <button
                        onClick={() => {
                          onRequestLogin()
                          setMenuOpen(false)
                        }}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-teal-50 transition-colors"
                      >
                        <span className="text-sm font-semibold text-teal-600 flex items-center gap-2">
                          <span className="text-base">🔐</span>
                          Iniciar sesión
                        </span>
                        <Icon name="chevron" size={14} className="text-teal-300" />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* ────────────────────────────────────────────────────────────────
            Pantalla simplificada: 3 elementos clave en 3 segundos
            ────────────────────────────────────────────────────────────────
        */}
          {effectiveBudget > 0 &&
            (() => {
              const spendingPct =
                monthlyBudget > 0 ? Math.round((totalSpent / monthlyBudget) * 100) : 0

              // Status message del snapshot: green, yellow, red
              const statusMessages: Record<string, string> = {
                green: 'Vas bien',
                yellow: 'Ojo, vas por encima',
                red: 'Te estás pasando',
              }
              const statusText = statusMessages[calmState] || 'Vas bien'

              return (
                <>
                  {/* 1. ESTADO (basado en snapshot.status) */}
                  <div className="mb-4">
                    <p className="text-sm font-semibold text-white/85 leading-snug">{statusText}</p>
                  </div>

                  {/* 2. NÚMERO PRINCIPAL: dinero disponible */}
                  <p className="text-[3.5rem] font-bold text-white tabular-nums leading-none mb-3">
                    {remaining >= 0 ? mm(remaining) : `−${mm(-remaining)}`}
                  </p>

                  {/* 3. LABEL: Disponible o Exceso según remaining */}
                  <p className="text-sm text-white/80 mb-5 font-medium">
                    {remaining >= 0
                      ? 'Disponible para gastar de tu presupuesto'
                      : 'Has excedido tu presupuesto'}
                  </p>

                  {/* 4. BARRA DE PROGRESO vs PRESUPUESTO */}
                  <div
                    className="h-2.5 rounded-full overflow-hidden"
                    style={{ background: 'rgba(255,255,255,.15)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${Math.min(100, spendingPct)}%`,
                        background:
                          calmState === 'red'
                            ? 'linear-gradient(90deg, #EF4444, #FCA5A5)'
                            : calmState === 'yellow'
                              ? 'linear-gradient(90deg, #FBBF24, #FCD34D)'
                              : 'linear-gradient(90deg, #10B981, #6EE7B7)',
                      }}
                    />
                  </div>
                </>
              )
            })()}
        </div>
      )}

      {/* ── Pockets ──────────────────────────────────────────────────────── */}
      {activePockets.length > 0 && (
        <div className="px-4 mt-6">
          <SectionHeader>Bolsillos</SectionHeader>
          <Card className="overflow-hidden">
            {activePockets.map((p, i) => {
              const spent = spentByPocket[p.id] ?? 0
              const budget = p.budget
              const shareRatio = spent / (totalSpent || 1)
              const budgetRatio = budget > 0 ? spent / budget : 0
              const pct = budget > 0 ? Math.round(budgetRatio * 100) : Math.round(shareRatio * 100)
              const pctLabel = budget > 0 ? 'del presupuesto' : 'del total'
              const icon = getPocketIcon(p.id, p.name, p.icon)
              const pal = getPocketPalette(p.id, i)
              const isExpanded = expandedPocket === p.id
              const pocketExpenses = expenses
                .filter((e) => e.pocketId === p.id)
                .sort((a, b) => b.date.localeCompare(a.date))
              const isLast = i === activePockets.length - 1

              return (
                <div key={p.id} className={!isLast ? 'border-b border-slate-100' : ''}>
                  <button
                    type="button"
                    onClick={() => setExpandedPocket(isExpanded ? null : p.id)}
                    className="w-full flex items-center gap-3 p-4 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
                  >
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-base leading-none shrink-0 select-none"
                      style={{ backgroundColor: pal.bg }}
                    >
                      {icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2 mb-2">
                        <span className="text-sm font-bold text-slate-800 truncate">{p.name}</span>
                        <div className="flex items-baseline gap-2 shrink-0">
                          <span className="text-sm font-bold text-slate-900 tabular-nums">
                            {mm(spent)}
                          </span>
                          <span className="text-[10px] font-bold" style={{ color: pal.text }}>
                            {pct}% {pctLabel}
                          </span>
                        </div>
                      </div>
                      <ProgressBar
                        ratio={budget > 0 ? budgetRatio : shareRatio}
                        thick
                        color={budget > 0 ? undefined : pal.bar}
                      />
                    </div>
                    <span
                      className="text-slate-300 shrink-0 text-lg transition-transform duration-200"
                      style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                    >
                      ›
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-slate-100 bg-slate-50/70">
                      {pocketExpenses.length === 0 ? (
                        <p className="text-xs text-slate-500 text-center py-4">
                          Sin movimientos en esta categoría
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {pocketExpenses.map((e) => {
                            const d = parseDateString(e.date) || new Date()
                            const dateStr = d.toLocaleDateString(config.locale, {
                              day: 'numeric',
                              month: 'short',
                            })
                            return (
                              <div
                                key={e.id}
                                className="flex items-center justify-between px-4 py-3 gap-3"
                              >
                                <span className="text-[10px] text-slate-500 font-medium shrink-0 w-12">
                                  {dateStr}
                                </span>
                                <span className="text-xs text-slate-700 flex-1 truncate capitalize">
                                  {e.concept}
                                </span>
                                <span className="text-xs font-bold text-slate-900 tabular-nums shrink-0">
                                  {mm(e.amount)}
                                </span>
                              </div>
                            )
                          })}
                          <div className="flex justify-between items-center px-4 py-2.5 bg-slate-100/80">
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                              {pocketExpenses.length} movimiento
                              {pocketExpenses.length !== 1 ? 's' : ''}
                            </span>
                            <span
                              className="text-xs font-bold tabular-nums"
                              style={{ color: pal.text }}
                            >
                              {mm(spent)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </Card>
        </div>
      )}

      {/* ── Insight cards ────────────────────────────────────────────────── */}
      {primaryInsight && (
        <div className="px-4 mt-6">
          <SectionHeader>Este mes</SectionHeader>

          {/* Primary insight — destacado */}
          {(() => {
            const s = KIND_STYLE[primaryInsight.kind]
            return (
              <div
                className="rounded-2xl overflow-hidden flex mb-3"
                style={{
                  background: s.bg,
                  border: `2px solid ${s.border}`,
                  boxShadow: '0 4px 12px rgba(15,23,42,.12)',
                }}
              >
                <div className="w-1.5 shrink-0" style={{ background: s.border }} />
                <div className="flex-1 px-5 py-4">
                  <div className="flex items-start gap-2.5 mb-2">
                    <span className="text-2xl leading-none mt-0.5 shrink-0">
                      {primaryInsight.icon}
                    </span>
                    <p className="text-base font-bold text-slate-900 leading-snug">
                      {primaryInsight.title}
                    </p>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed mb-3 pl-8">
                    {primaryInsight.body}
                  </p>
                  <p
                    className="text-sm font-semibold leading-snug pl-8"
                    style={{ color: s.action }}
                  >
                    → {primaryInsight.action}
                  </p>
                </div>
              </div>
            )
          })()}

          {/* Secondary insights — compactos */}
          {secondaryInsights.length > 0 && (
            <div className="space-y-2">
              {secondaryInsights.map((ins, i) => {
                const s = KIND_STYLE[ins.kind]
                return (
                  <div
                    key={i}
                    className="rounded-2xl overflow-hidden flex"
                    style={{
                      background: s.bg,
                      border: `1px solid ${s.border}22`,
                      boxShadow: '0 1px 4px rgba(15,23,42,.06)',
                    }}
                  >
                    <div className="w-1 shrink-0" style={{ background: s.border }} />
                    <div className="flex-1 px-4 py-3">
                      <div className="flex items-start gap-2 mb-1">
                        <span className="text-sm leading-none mt-0.5 shrink-0">{ins.icon}</span>
                        <p className="text-xs font-bold text-slate-900 leading-snug">{ins.title}</p>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed mb-1.5 pl-5">
                        {ins.body}
                      </p>
                      <p
                        className="text-[11px] font-semibold leading-snug pl-5"
                        style={{ color: s.action }}
                      >
                        → {ins.action}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Monthly progress bar ─────────────────────────────────────────── */}
      {expenses.length > 0 && (
        <div className="px-4 mt-6">
          <div
            className="rounded-2xl px-4 py-3.5 bg-white border border-slate-100 flex items-center justify-between"
            style={{ boxShadow: '0 1px 3px rgba(15,23,42,.04)' }}
          >
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500 mb-0.5">
                Mes en curso
              </p>
              <p className="text-sm font-semibold text-slate-700">
                Día {day} de {daysInMonth} · {expenses.length} registros
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, Math.round(calendarRate * 100))}%`,
                    background: 'linear-gradient(90deg, #0f766e, #14b8a6)',
                  }}
                />
              </div>
              <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                {Math.round(calendarRate * 100)}%
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
