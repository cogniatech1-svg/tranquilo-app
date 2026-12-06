# TASK-011: Cuadre con mi cuenta y dinero que debo (pantalla y guardado)

| Campo       | Valor                                             |
| ----------- | ------------------------------------------------- |
| Responsable | Codex                                             |
| Revisa      | Claude                                            |
| Rama        | `task/011-cuadre`                                 |
| Depende de  | `lib/reconcile.ts` (ya en `main`, de Claude)      |
| Reglas      | `AGENTS.md` completo · `CLAUDE.md` §4, §5, §6, §9 |

## Objetivo

La persona anota lo que debe y escribe cuánto tiene de verdad en su cuenta; la app le dice cuánto puede gastar y si
cuadra con sus registros. **No cambia "Total disponible" ni ninguna cifra existente.**

## Decisiones ya tomadas (no reabrir)

1. **Cálculo:** solo con `summarizeBalance(totalAvailable, totalExpenses, deudas)` y `checkBalance` de
   `lib/reconcile.ts` (no tocarlo; los dos primeros valores salen del `snapshot` que ya existe). No duplicar fórmulas.
2. **Dónde:** sección nueva "Mi cuenta y lo que debo" en Presupuesto, justo después de la tarjeta de "Total
   disponible", **solo cuando el mes activo es el mes real actual**.
3. Muestra **Disponible real** (grande; en rojo si es negativo) y debajo: "Según tus registros" (`appBalance`),
   "Debes (sin descontar)" y, si es mayor que 0, "Ya descontado, sin pagar".
4. **Lo que debo:** lista con crear, editar, borrar y "Pagada". Campos: concepto, monto entero > 0, fecha límite
   opcional, y la pregunta **"¿Ya lo registraste como gasto o inversión?"** (Sí / No; por defecto No), con ayuda:
   "Si dices que no, se resta de tu disponible real".
5. **Marcar pagada:** si `deducted` es false, ofrecer "Registrar el gasto" (elige bolsillo; usa el mismo
   `handleSaveExpense`, fecha de hoy) o "Solo marcar pagada". Si es true, solo marcar. Las pagadas se ocultan tras
   "Ver pagadas".
6. **Cuadre:** campo "¿Cuánto tienes hoy entre cuentas y efectivo?" y botón **Comparar**. Resultados:
   - cuadra: "Todo cuadra";
   - `missing_expenses`: "Tienes $X menos de lo esperado. Puede haber gastos sin registrar.";
   - `extra_money`: "Tienes $X más de lo esperado. Puede faltar un ingreso o haber un gasto repetido."
     Muestra también "Deberías tener: $Y" y guarda el último cuadre (fecha, monto escrito, diferencia):
     "Último cuadre: 6 dic, diferencia $0". **Nunca crea gastos ni ingresos de ajuste solo.**
7. **Guardado:** `lib/hooks/useCommitments.ts` calcado de `useRecurring` (`localStorage`
   `tranquilo_commitments_v1_<userId>` y Supabase solo con sesión autenticada) y `lib/commitmentsCloud.ts`
   (tabla `commitments`: `user_id`, `id text`, `kind text` 'debt'|'check', `data jsonb`). Si la tabla falta, solo
   local con `console.warn`. SQL en `supabase/migrations/<AAAAMMDDHHMMSS>_commitments.sql` con RLS como
   `recurring_rules`, **sin aplicarlo**.
8. Montos con `maskMoney` respetando el modo privacidad; el campo de cuadre usa el formato de montos de la app.
   Textos en español neutro; botones de solo ícono con `aria-label`.

## Archivos permitidos

Nuevos: `lib/hooks/useCommitments.ts`, `lib/commitmentsCloud.ts`, `components/CuadreSection.tsx`,
`supabase/migrations/*_commitments.sql`, `lib/__tests__/commitmentsCloud.test.ts`, `e2e/cuadre.spec.ts`.
Modificar solo lo mínimo: `screens/BudgetScreen.tsx` y `app/page.tsx` (CRLF: edita en el sitio).
Fuera de alcance: `lib/reconcile.ts`, `lib/financialEngine.ts`, `lib/types.ts`, `lib/supabase.ts`, `monthlyHistory`.

## Criterios de aceptación

- [ ] Una deuda sin descontar baja el disponible real; una ya descontada sube "Deberías tener".
- [ ] "Total disponible" muestra lo mismo que antes.
- [ ] Los tres resultados del cuadre se ven bien; el último persiste al recargar (modo sin cuenta).
- [ ] La sección no aparece en meses pasados ni futuros.
- [ ] Pruebas de la nube (éxito, tabla ausente, sin sesión) y e2e con Supabase simulado.
- [ ] `typecheck`, `test:unit`, `npx playwright test` en verde; eslint sin errores; prettier aplicado.
- [ ] Nota final: qué se probó, qué no, y qué pasa al migrar de invitado a cuenta.
