# TASK-008: Conectar los gastos recurrentes a la pantalla

| Campo       | Valor                                              |
| ----------- | -------------------------------------------------- |
| Responsable | Codex                                              |
| Revisa      | Claude                                             |
| Rama        | `task/008-recurrentes-ui`                          |
| Depende de  | TASK-001 (`lib/recurring.ts`, ya en `main`)        |
| Reglas      | `AGENTS.md` completo · `CLAUDE.md` §4, §5, §6, §20 |

## Objetivo

La persona crea reglas de gasto recurrente (arriendo, suscripciones) y, cada mes, ve cuáles faltan por registrar y las
registra con un toque. **Nada se registra solo.**

## Decisiones ya tomadas (no reabrir)

1. **Dónde:** sección nueva "Gastos recurrentes" en Presupuesto, **antes** de "Inversiones del mes".
2. **Pendientes del mes activo:** se calculan con `pendingForMonth(reglas, mesActivo, gastosDelMes)`. Cada una muestra
   concepto, monto, bolsillo y fecha, con botón **Registrar**. Hay un botón **Registrar todos** si hay más de una.
3. **Registrar** crea un gasto normal llamando al mismo `handleSaveExpense` que usa el panel de "Nuevo gasto"
   (así se reutilizan la creación del mes, la herencia de bolsillos y el guardado). Fecha del gasto = la esperada de la
   regla, pero **nunca posterior a hoy**: si la fecha esperada es futura se usa hoy.
4. **Mis recurrentes:** lista de reglas con crear, editar y borrar. Campos: concepto, monto, bolsillo (lista de los
   bolsillos del mes activo), día del mes (1–31), frecuencia mensual o anual (con mes del año), mes de inicio
   (por defecto el mes activo), mes de fin opcional, activa sí/no. Validación en el formulario con los mismos límites de
   `lib/recurring.ts` (monto entero > 0, día 1–31, concepto no vacío). Borrar una regla **no** toca gastos ya registrados.
5. **Sin reglas:** estado vacío con una frase y el botón "Agregar".
6. **Guardado:** `lib/hooks/useRecurring.ts`, calcado de `lib/hooks/useInvestments.ts`: `localStorage`
   (`tranquilo_recurring_v1_<userId>`) y, solo con sesión autenticada, Supabase en segundo plano. La nube va en un archivo
   **nuevo** `lib/recurringCloud.ts` (no tocar `lib/supabase.ts`) con la tabla `recurring_rules`. **Esa tabla todavía no
   existe en la base**: si falta o falla, la app sigue con el guardado local y solo registra un `console.warn`, sin aviso
   rojo. Entrega el SQL en `supabase/migrations/<AAAAMMDDHHMMSS>_recurring_rules.sql` (sin aplicarlo), con RLS y
   políticas siguiendo el patrón de `scripts/rls_policies_fase1.sql`.
7. **Invitados:** igual que `useInvestments`. Revisa cómo migra lo de invitado a cuenta y, si las reglas se perderían,
   descríbelo en la nota final (no lo resuelvas aquí).
8. Textos en español neutro. Montos con `maskMoney`, respetando el modo privacidad. Mismo estilo visual que las demás
   tarjetas de Presupuesto. Botones de solo ícono con `aria-label`.

## Archivos permitidos

Nuevos: `lib/hooks/useRecurring.ts`, `lib/recurringCloud.ts`, `components/RecurringSection.tsx`,
`supabase/migrations/*_recurring_rules.sql`, `lib/__tests__/recurringCloud.test.ts`, `e2e/recurring.spec.ts`.
Modificar **solo lo mínimo** en: `screens/BudgetScreen.tsx` (props y render de la sección) y `app/page.tsx`
(llamar al hook, pasar props a `BudgetScreen`, pasar `handleSaveExpense`). No refactorizar nada.
Fuera de alcance: `lib/recurring.ts`, `lib/types.ts`, `lib/supabase.ts`, `lib/financialEngine.ts`, estructura de
`monthlyHistory`. Edita en el sitio: `app/page.tsx` usa CRLF.

## Criterios de aceptación

- [ ] Crear, editar, borrar y desactivar una regla; persiste al recargar (modo sin cuenta).
- [ ] Una regla mensual aparece como pendiente en el mes activo; **Registrar** crea el gasto y deja de estar pendiente;
      **Registrar todos** crea todos; ningún gasto se crea sin tocar el botón.
- [ ] Regla anual solo aparece en su mes; fecha futura se registra con la de hoy.
- [ ] Sin la tabla en Supabase (simulada con error), no hay aviso rojo y todo funciona local.
- [ ] Pruebas: `recurringCloud` (éxito, tabla ausente, sesión no autenticada) y un e2e con Supabase simulado.
- [ ] `typecheck`, `test:unit`, `build`, `npx playwright test` en verde; `npx eslint` de los archivos tocados sin errores
      ni advertencias nuevas; `git diff --stat main...HEAD` solo lista archivos permitidos.
- [ ] Nota final: qué se probó, qué no, y qué pasa con las reglas al migrar de invitado a cuenta.
