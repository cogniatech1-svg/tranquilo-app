# TASK-002: Pruebas de caracterización de `lib/dataMigration.ts`

| Campo       | Valor                                       |
| ----------- | ------------------------------------------- |
| Responsable | Codex                                       |
| Revisa      | Claude                                      |
| Rama        | `task/002-pruebas-migracion`                |
| Depende de  | —                                           |
| Reglas      | `AGENTS.md` §3, §4, §7 · `CLAUDE.md` §4, §6 |

## Contexto

`lib/dataMigration.ts` repara y normaliza los datos de la persona **cada vez que se abre la app** (`app/page.tsx`,
`repairStoredData`). Un error ahí borra o recategoriza gastos reales sin avisar: ya pasó dos veces (gastos huérfanos
y compras idénticas del mismo día descartadas como duplicadas). Tiene pocas pruebas. Esta tarea fija por escrito
cómo se comporta hoy.

## Objetivo

Pruebas unitarias que describan el comportamiento **actual** de las funciones exportadas de `lib/dataMigration.ts`,
para detectar cualquier cambio futuro que pierda datos. **No se cambia el código de producción.**

## Archivos permitidos

- `lib/__tests__/dataMigration.test.ts` (ya existe: agregar bloques `describe` nuevos al final; **no modificar ni
  borrar** las pruebas que ya hay).

Fuera de alcance: `lib/dataMigration.ts` y cualquier otro archivo.

## Qué cubrir

Funciones exportadas: `normalizePocketId`, `getEmptyPocketsStructure`, `generateStarterPockets`,
`sanitizeOrphanExpenses`, `repairMonthRecord`, `repairStoredData`.

1. **`sanitizeOrphanExpenses`**: gasto con bolsillo existente se conserva; con bolsillo inexistente pasa a
   `unassigned` y **no se elimina**; `unassigned` siempre es válido; con la lista de bolsillos **vacía** los gastos
   conservan su `pocketId`; no muta la entrada; el monto y el resto de campos no cambian.
2. **`repairMonthRecord`**: entrada nula, `undefined`, un texto o un número devuelve un mes vacío válido sin lanzar
   error; `income`/`savings` que no son número pasan a 0; `pockets` que no es un arreglo pasa a `[]` y un arreglo
   vacío **se respeta**; fechas `DD/MM/YYYY` pasan a `YYYY-MM-DD` y las que ya son ISO no cambian; un gasto sin `id`
   recibe uno; un gasto sin concepto recibe `Sin nombre`; los ingresos extra también corrigen su fecha;
   `manualBudget` se conserva.
3. **`repairStoredData`**: entrada vacía o inválida no lanza error; cada mes de `monthlyHistory` pasa por la
   reparación; no se pierde ningún mes; los campos que no son de finanzas (por ejemplo `profile`) se conservan.
4. **`normalizePocketId`**: casos que hoy transforma y casos que deja igual.
5. **`generateStarterPockets`**: con ingreso 0 y con ingreso positivo; los presupuestos suman lo esperado según el
   código actual.

Para cada caso, **lee la función y documenta lo que hace hoy**. Si el comportamiento actual te parece un error
(pierde datos, es inconsistente o contradice un comentario), **no lo arregles ni cambies la prueba para que
"quede bien"**: escribe la prueba con el comportamiento actual, márcala con un comentario `// REVISAR:` que explique
el problema, y descríbelo en la nota final.

## Criterios de aceptación

- [ ] Hay pruebas para cada uno de los cinco puntos de arriba, con al menos 25 pruebas nuevas en total.
- [ ] Las pruebas que ya existían siguen intactas y pasan.
- [ ] `npm run typecheck`, `npm run test:unit` y `npm run build` en verde.
- [ ] `npx eslint lib/__tests__/dataMigration.test.ts` sin errores ni advertencias.
- [ ] `git diff --stat main...HEAD` lista **solo** `lib/__tests__/dataMigration.test.ts`.
- [ ] La nota final lista cada `// REVISAR:` encontrado (o dice "ninguno").
