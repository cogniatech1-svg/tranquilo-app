# TASK-001: Motor de gastos recurrentes (lógica pura)

| Campo       | Valor                                       |
| ----------- | ------------------------------------------- |
| Responsable | Codex                                       |
| Revisa      | Claude                                      |
| Rama        | `task/001-recurrentes`                      |
| Depende de  | —                                           |
| Reglas      | `AGENTS.md` §3, §4, §7 · `CLAUDE.md` §6, §9 |

## Objetivo

Funciones puras que, dadas unas reglas de gasto recurrente (arriendo, suscripciones, cuotas) y un mes, calculan
qué gastos se esperan ese mes y cuáles **todavía no se han registrado**. Esta tarea es solo la lógica: no hay
pantalla, no se guarda nada y no se conecta a `monthlyHistory` (eso lo integra Claude después).

## Archivos permitidos

Solo dos archivos nuevos:

- `lib/recurring.ts`
- `lib/__tests__/recurring.test.ts`

Fuera de alcance (no tocar): `lib/types.ts`, `app/page.tsx`, `lib/supabase.ts`, `lib/financialEngine.ts`,
`lib/carryOver.ts`, `lib/monthRecord.ts`, `screens/**`, `components/**`, `package.json`.

`lib/recurring.ts` solo puede importar el tipo `Expense` de `./types` y nada más.

## Contrato

```ts
import type { Expense } from './types'

export interface RecurringRule {
  id: string
  concept: string
  amount: number // pesos enteros, > 0
  pocketId: string
  frequency: 'monthly' | 'yearly'
  dayOfMonth: number // 1 a 31
  /** Solo para frequency 'yearly': mes del año, 1 a 12. */
  monthOfYear?: number
  startMonth: string // 'YYYY-MM', inclusive
  endMonth?: string // 'YYYY-MM', inclusive; sin valor = sin fin
  active: boolean
}

export interface ExpectedExpense {
  ruleId: string
  concept: string
  amount: number
  pocketId: string
  date: string // 'YYYY-MM-DD'
}

export function expectedForMonth(rules: RecurringRule[], month: string): ExpectedExpense[]

export function pendingForMonth(
  rules: RecurringRule[],
  month: string,
  registered: Expense[]
): ExpectedExpense[]
```

## Reglas de comportamiento

1. `expectedForMonth` devuelve un gasto esperado por cada regla que aplique al mes `month` (`'YYYY-MM'`).
2. Una regla aplica si: `active` es `true`, `startMonth <= month`, no hay `endMonth` o `month <= endMonth`, y
   - `frequency: 'monthly'`: aplica todos los meses del rango;
   - `frequency: 'yearly'`: aplica solo cuando el número de mes de `month` es igual a `monthOfYear`.
3. La fecha esperada usa `dayOfMonth`; si el mes tiene menos días (31 en abril, 29 o 30 en febrero), se usa el
   **último día del mes**. Año bisiesto correcto.
4. Reglas inválidas se **ignoran sin lanzar error**: `amount` no finito o `<= 0`, `dayOfMonth` fuera de 1–31 o no
   entero, `startMonth`/`endMonth` con formato distinto de `YYYY-MM`, `yearly` sin `monthOfYear` válido (1–12),
   `concept` vacío tras recortar espacios.
5. Resultado ordenado por `date` ascendente y, a igual fecha, por `concept` (comparación sin distinguir mayúsculas).
6. `pendingForMonth` devuelve los esperados que **no tienen un gasto registrado equivalente** en `registered`.
   Un gasto registrado es equivalente si: su fecha cae en el mes (`date.slice(0, 7) === month`), su `amount` es
   igual, y su `concept` coincide con el de la regla **sin distinguir mayúsculas, tildes ni espacios sobrantes**.
7. Cada gasto registrado cubre **como máximo un** esperado (uno a uno): dos reglas con el mismo concepto y monto
   necesitan dos gastos registrados para quedar cubiertas.
8. Las funciones son puras: sin `Date.now()`, sin `new Date()` sin argumentos, sin `localStorage`, sin red, y no
   mutan sus parámetros.

## Criterios de aceptación

- [ ] `expectedForMonth` cumple las reglas 1 a 5, con prueba para cada una (mensual, anual, fuera de rango, inactiva,
      `endMonth`, día 31 en abril, 29 de febrero en año bisiesto y no bisiesto, orden).
- [ ] Una prueba por cada tipo de regla inválida de la regla 4, comprobando que se ignora sin lanzar error.
- [ ] `pendingForMonth` cumple las reglas 6 y 7, incluyendo equivalencia sin tildes ni mayúsculas ("Arriendo" =
      " arriendo "), monto distinto = no equivalente, otro mes = no equivalente y la correspondencia uno a uno.
- [ ] Una prueba comprueba que los parámetros de entrada no se mutan (`Object.freeze` profundo).
- [ ] `npm run typecheck`, `npm run test:unit` y `npm run build` en verde.
- [ ] `npx eslint lib/recurring.ts lib/__tests__/recurring.test.ts` sin errores ni advertencias.
- [ ] `git diff --stat main...HEAD` lista **solo** los dos archivos permitidos.

## Nota final esperada

Qué se probó y qué no. No hay interfaz, así que "no aplica" para la prueba en el celular.
