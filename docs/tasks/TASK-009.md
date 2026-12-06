# TASK-009: Registro automático de gastos recurrentes fijos

| Campo       | Valor                                              |
| ----------- | -------------------------------------------------- |
| Responsable | Codex                                              |
| Revisa      | Claude                                             |
| Rama        | `task/009-recurrentes-auto`                        |
| Depende de  | TASK-008 fusionada en `main` (no empezar antes)    |
| Reglas      | `AGENTS.md` completo · `CLAUDE.md` §4, §5, §6, §20 |

## Objetivo

Una regla recurrente de monto fijo (arriendo, suscripción) puede marcarse como **automática**: cuando llega su fecha,
la app registra el gasto sola, una sola vez. Las reglas no automáticas siguen igual que en TASK-008 (pendientes con botón).

## Decisiones ya tomadas (no reabrir)

1. **Campo nuevo en la regla:** `autoRegister?: boolean` (por defecto `false`). Se agrega a `RecurringRule` en
   `lib/recurring.ts` y a la tabla `recurring_rules` (columna `auto_register boolean not null default false`, en un
   archivo de migración **nuevo**, sin aplicarlo). Reglas guardadas antes sin el campo = no automáticas.
2. **Formulario:** interruptor "Registrar automáticamente" con la ayuda "Úsalo solo si el monto es siempre igual".
3. **Cuándo corre:** al abrir la app y cuando cambian las reglas, **solo para el mes real actual** (nunca meses
   pasados ni futuros) y **solo después de que los datos del usuario terminaron de cargar** (hidratación completa).
   Registrar antes de cargar duplicaría o perdería gastos: es el riesgo principal de esta tarea.
4. **Qué registra:** las reglas con `autoRegister` activas cuya fecha esperada en el mes real ya llegó
   (`fecha esperada <= hoy`) y que `pendingForMonth` aún marca como pendientes. El gasto lleva **la fecha esperada**
   (aunque haya pasado: si la app no se abrió el día 5, el gasto queda con fecha día 5). Se crea con el mismo
   `handleSaveExpense` de TASK-008.
5. **Una sola vez:** además de `pendingForMonth`, se guarda un registro de "ya procesadas" por regla y mes
   (clave `<idRegla>:<AAAA-MM>`) en `localStorage` (`tranquilo_recurring_auto_v1_<userId>`). Si la persona borra un
   gasto automático, **no vuelve a crearse**. Guardar la clave **antes** de crear el gasto y protegerlo contra doble
   ejecución (por ejemplo `useRef` o bandera, también con React StrictMode que corre los efectos dos veces).
6. **Aviso:** al registrar automáticamente, mostrar un mensaje corto y descartable ("Se registraron N gastos
   recurrentes: Arriendo, …") reutilizando el mecanismo de avisos existente. Sin modal.
7. **Reglas no automáticas** y todo lo demás de TASK-008: sin cambios de comportamiento.
8. Si falla la creación de un gasto, no marcar la clave como procesada y no reintentar en bucle (un intento por carga).

## Archivos permitidos

Modificar: `lib/recurring.ts` (solo el campo y, si hace falta, una función pura nueva `dueAutoRules`), `lib/recurringCloud.ts`,
`lib/hooks/useRecurring.ts`, `components/RecurringSection.tsx`, `lib/__tests__/recurring.test.ts`,
`lib/__tests__/recurringCloud.test.ts`, `e2e/recurring.spec.ts`. Nuevo: `supabase/migrations/*_recurring_auto.sql`.
`app/page.tsx` solo lo mínimo (llamar al efecto con los datos ya hidratados). Fuera de alcance: `lib/types.ts`,
`lib/supabase.ts`, `lib/financialEngine.ts`, estructura de `monthlyHistory`. `app/page.tsx` usa CRLF: edita en el sitio.

## Criterios de aceptación

- [ ] Pruebas unitarias de la función pura: regla automática con fecha ya cumplida, fecha futura (no), regla ya
      registrada (no), regla no automática (no), anual fuera de su mes (no), mes distinto del real (no).
- [ ] e2e: con una regla automática vencida, al abrir la app aparece el gasto una sola vez, incluso tras recargar;
      si se borra ese gasto y se recarga, no reaparece; una regla no automática sigue pendiente.
- [ ] Ningún gasto se crea antes de que termine la carga de datos (cubrirlo con prueba o explicarlo en la nota).
- [ ] `typecheck`, `test:unit`, `build`, `npx playwright test` en verde; eslint de archivos tocados sin errores.
- [ ] Nota final: qué se probó, qué no, y riesgos que veas (p. ej. dos dispositivos abiertos a la vez).
