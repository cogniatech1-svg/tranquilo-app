import { Icon } from './ui/Icon'
import { getPocketIcon, getPocketPalette, maskMoney } from '../lib/config'
import type { CountryConfig } from '../lib/config'
import type { Expense, Pocket } from '../lib/types'
import { DEFAULT_POCKETS } from '../lib/constants'

interface Props {
  expense: Expense
  pocket?: Pocket
  pocketIndex?: number
  config: CountryConfig
  onEdit?: (e: Expense) => void
  onDelete?: (id: string) => void
  showDivider?: boolean
  isPrivacyMode?: boolean
}

export function TransactionItem({
  expense,
  pocket,
  pocketIndex = 0,
  config,
  onEdit,
  onDelete,
  showDivider = true,
  isPrivacyMode = false,
}: Props) {
  // Ensure pocket exists, fallback to default
  const safePocket = pocket ?? DEFAULT_POCKETS[pocketIndex] ?? DEFAULT_POCKETS[0]

  const icon = getPocketIcon(safePocket.id, safePocket.name, safePocket.icon)
  const pal = getPocketPalette(safePocket.id, pocketIndex)
  const bgColor = pal?.bg ?? '#e2e8f0'
  const textColor = pal?.text ?? '#64748b'

  return (
    <div
      className={`flex items-center gap-3 px-4 py-3.5 ${
        showDivider ? 'border-b border-slate-50' : ''
      }`}
    >
      {/* Icon */}
      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-xl leading-none select-none"
        style={{ backgroundColor: bgColor }}
      >
        {icon}
      </div>

      {/* Text */}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-slate-800 capitalize truncate leading-tight">
          {expense.concept}
        </p>
        {pocket && (
          <p className="text-[11px] mt-0.5 font-medium" style={{ color: textColor }}>
            {pocket.name}
          </p>
        )}
      </div>

      {/* Amount */}
      <span className="text-sm font-bold text-slate-900 tabular-nums shrink-0">
        {maskMoney(expense.amount, config, isPrivacyMode)}
      </span>

      {/* Actions */}
      {(onEdit || onDelete) && (
        <div className="flex gap-0.5 shrink-0">
          {onEdit && (
            <button
              aria-label={`Editar ${expense.concept}`}
              onClick={() => onEdit(expense)}
              className="p-1.5 text-slate-500 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors"
            >
              <Icon name="edit" size={14} />
            </button>
          )}
          {onDelete && (
            <button
              aria-label={`Eliminar ${expense.concept}`}
              onClick={() => onDelete(expense.id)}
              className="p-1.5 text-slate-500 hover:text-red-500 rounded-xl hover:bg-red-50 transition-colors"
            >
              <Icon name="trash" size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
