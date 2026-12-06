# TASK-010: Descargar el historial por mes y bien diferenciado

| Campo       | Valor                                     |
| ----------- | ----------------------------------------- |
| Responsable | Codex                                     |
| Revisa      | Claude                                    |
| Rama        | `task/010-exportar`                       |
| Reglas      | `AGENTS.md` completo · `CLAUDE.md` §4, §6 |

## Objetivo

La persona descarga **todo el historial o un solo mes**, y al abrirlo en Excel (configuración de Colombia) se ve
ordenado y con cada cosa separada. Hoy `handleExportCSV` (`app/page.tsx`) baja solo gastos e ingresos extra, todo junto.

## Decisiones ya tomadas (no reabrir)

1. Los dos accesos actuales ("Exportar datos" en Inicio y "Descargar CSV" en Perfil) abren un panel pequeño con:
   **periodo** (Todo el historial · un mes de la lista de meses con datos; por defecto el mes actual) y **formato**
   (**Excel ordenado**, por defecto · **CSV para volver a importar**).
2. **CSV:** mismas columnas y formato de hoy (el importador de Perfil debe seguir leyéndolo), filtrado por periodo.
3. **Excel (`.xlsx`):** librería `write-excel-file` (dependencia nueva autorizada), cargada con `import()` dinámico.
   Hojas, en este orden, omitiendo las vacías salvo Resumen:
   - **Resumen:** una fila por mes (Mes, Ingreso base, Ingresos extra, Gastos, Pagos de inversión, Balance del mes)
     y fila de totales.
   - **Gastos:** Fecha, Bolsillo, Concepto, Monto; agrupados por mes con una fila de título por mes y su subtotal.
   - **Ingresos:** Fecha, Tipo (base o extra), Concepto, Monto.
   - **Bolsillos:** Mes, Bolsillo, Presupuesto, Gastado, Queda.
   - **Inversiones:** Fecha, Inversión, Nota, Monto (pagos del periodo).
   - **Recurrentes:** Concepto, Monto, Bolsillo, Día, Frecuencia, Activa, Automática (todas las reglas).
     Encabezados en negrita con color de fondo `#0F766E` y texto blanco, anchos de columna legibles, montos como
     **números** con formato de miles, fechas como fecha, fila de encabezado fija si la librería lo permite.
4. Toda la preparación de filas va en una función pura en `lib/exportData.ts` (sin DOM), con pruebas.
5. Nombre del archivo: `tranquilo-2026-12.xlsx` (un mes) o `tranquilo-historial-AAAA-MM-DD.xlsx` (todo).
6. Textos en español neutro. Botones de solo ícono con `aria-label`.

## Archivos permitidos

Nuevos: `lib/exportData.ts`, `lib/exportFiles.ts`, `components/ExportSheet.tsx`, `lib/__tests__/exportData.test.ts`,
`e2e/export.spec.ts`. Modificar solo lo mínimo: `app/page.tsx` (abrir el panel y pasarle los datos),
`package.json` y `package-lock.json`. Fuera de alcance: importador, `lib/types.ts`, `lib/supabase.ts`,
`lib/financialEngine.ts`, `monthlyHistory`. `app/page.tsx` usa CRLF: edita en el sitio.

## Criterios de aceptación

- [ ] Descargar un mes trae solo ese mes en todas las hojas; "Todo" trae todos.
- [ ] El CSV descargado se puede volver a importar como antes.
- [ ] Pruebas unitarias de `exportData` (un mes, todo, hojas vacías, totales) y un e2e que descargue ambos formatos.
- [ ] `typecheck`, `test:unit`, `npx playwright test` en verde; eslint sin errores; prettier aplicado.
- [ ] Nota final: qué se probó y qué no (p. ej. no se abrió en Excel real).
