# Tareas

Una spec por tarea (`TASK-NNN.md`) con cabecera de responsable, rama y dependencias, objetivo, archivos permitidos,
criterios de aceptación y pruebas. Las reglas generales están en `AGENTS.md`.

Plantilla mínima de una spec:

```markdown
# TASK-NNN: título corto

| Campo       | Valor                   |
| ----------- | ----------------------- |
| Responsable | Codex                   |
| Revisa      | Claude                  |
| Rama        | `task/NNN-titulo-corto` |
| Depende de  | —                       |

## Objetivo

Una frase: qué podrá hacer la persona (o el código) al terminar.

## Archivos permitidos

Lista exacta. Todo lo demás está fuera de alcance.

## Criterios de aceptación

- [ ] Comportamiento verificable 1
- [ ] Comportamiento verificable 2
```

Antes de enviar una spec se coteja la lista de archivos permitidos con el código real de `main`.

## Estado

| Tarea                   | Título                                            | Depende de | Estado    |
| ----------------------- | ------------------------------------------------- | ---------- | --------- |
| [TASK-001](TASK-001.md) | Motor de gastos recurrentes (lógica pura)         | —          | Fusionada |
| [TASK-002](TASK-002.md) | Pruebas de caracterización de dataMigration       | —          | En curso  |
| [TASK-003](TASK-003.md) | Pruebas de insightsEngine                         | —          | En cola   |
| [TASK-004](TASK-004.md) | Pruebas del guardado en Supabase                  | —          | En cola   |
| [TASK-005](TASK-005.md) | Pruebas end-to-end (Playwright)                   | —          | En cola   |
| [TASK-006](TASK-006.md) | Reparación de datos sin perder meses ni bolsillos | —          | En cola   |
| [TASK-007](TASK-007.md) | Nombres accesibles en botones de solo ícono       | —          | En cola   |

## Trabajo de Claude (no se delega a Codex)

Piezas donde un error sale caro y que tocan `app/page.tsx`, `lib/supabase.ts` o la persistencia:

- Avisar cuando un gasto no se guarda en Supabase, en lugar de perderse en silencio.
- Integrar los gastos recurrentes en la pantalla y en `monthlyHistory` (después de aprobar el diseño).
- Seguridad: `public/`, claves y visibilidad del repositorio.

## Hallazgos pendientes (de las pruebas de TASK-002 a TASK-005)

Cada uno está marcado con `// REVISAR:` en su prueba. Ninguno se arregló todavía.

| Prioridad | Hallazgo                                                                                                                                                                     | Dónde                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Alta      | Un mes nulo dentro de `monthlyHistory` hace que la reparación aborte **todo** el historial                                                                                   | `lib/dataMigration.ts` (`repairStoredData`) |
| Alta      | Dos bolsillos cuyo id se normaliza igual: se conserva solo el primero, con su presupuesto                                                                                    | `lib/dataMigration.ts`                      |
| Media     | Falta la columna `data` en `concept_map` y `learned_category_map`: lo aprendido nunca llega a la nube                                                                        | Supabase                                    |
| Media     | Si falla guardar gastos o ingresos, igual se intenta borrar los obsoletos                                                                                                    | `lib/supabase.ts`                           |
| Media     | El botón "+" no tiene nombre accesible (`aria-label`)                                                                                                                        | `screens/*`                                 |
| Baja      | `generateStarterPockets` redondea hacia abajo aunque el comentario dice "más cercano"                                                                                        | `lib/dataMigration.ts`                      |
| Baja      | Insights: "0% menos" con meses iguales, "-0%" en categorías, gastos con fecha futura cuentan en la semana actual, `parseDateString` con texto inválido devuelve Invalid Date | `lib/insightsEngine.ts`                     |
