# TASK-003: Pruebas de caracterización de `lib/insightsEngine.ts`

| Campo       | Valor                       |
| ----------- | --------------------------- |
| Responsable | Codex                       |
| Revisa      | Claude                      |
| Rama        | `task/003-pruebas-insights` |
| Reglas      | `AGENTS.md` §3, §4, §7      |

## Objetivo

Pruebas unitarias del comportamiento **actual** de `generateInsights`, `buildHistorial` y `parseDateString`
(`lib/insightsEngine.ts`). No se cambia código de producción.

## Archivos permitidos

- `lib/__tests__/insightsEngine.test.ts` (nuevo)

## Qué cubrir

- `parseDateString`: `YYYY-MM-DD`, ISO con hora, `DD/MM/YYYY`, vacío y basura (devuelve `null`).
- `buildHistorial`: sin historial; un mes; más de 6 meses (solo los 6 más recientes, de nuevo a antiguo); mes con
  ingreso y sin ingreso; `isBest`; `vsLast`; `topCategory`; `trendMsg`.
- `generateInsights`: sin datos; gasto sobre el presupuesto; bolsillo excedido; mes con pocos días; cada rama de
  insight que el código tenga, con una entrada mínima que la active.
- Datos de entrada ficticios. Pruebas deterministas: fija la fecha con `vi.useFakeTimers` y `vi.setSystemTime`.
- Si un comportamiento parece un error, escribe la prueba con lo que hace hoy, marca `// REVISAR:` y descríbelo en la nota final.

## Criterios

- [ ] Al menos 20 pruebas, todas deterministas (repetir 3 veces da el mismo resultado).
- [ ] `typecheck`, `test:unit`, `build` en verde; `npx eslint` del archivo sin errores ni advertencias.
- [ ] `git diff --stat main...HEAD` lista solo el archivo permitido.
