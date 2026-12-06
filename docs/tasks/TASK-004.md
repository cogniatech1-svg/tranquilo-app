# TASK-004: Pruebas del guardado en Supabase (`saveUserData`) con cliente simulado

| Campo       | Valor                       |
| ----------- | --------------------------- |
| Responsable | Codex                       |
| Revisa      | Claude                      |
| Rama        | `task/004-pruebas-guardado` |
| Reglas      | `AGENTS.md` §3, §4, §5, §6  |

## Contexto

`saveUserData` (`lib/supabase.ts`) ahora sigue guardando lo demás cuando una escritura falla y, al final, lanza
`No se guardaron en la nube: <lista>. Siguen guardados en este dispositivo.` Debe quedar protegido con pruebas.

## Objetivo

Pruebas unitarias de `saveUserData` con el cliente de Supabase **simulado** (`vi.mock`). Nunca red real ni claves.

## Archivos permitidos

- `lib/__tests__/supabaseSave.test.ts` (nuevo)
  No se modifica `lib/supabase.ts`. Si hace falta una costura para simular, cuéntalo en la nota final en lugar de tocarlo.

## Qué cubrir

- Todo bien: no lanza y llama a las tablas esperadas (`users`, `pockets`, `monthly_records`, `expenses`, `extra_incomes`).
- Falla el upsert de `expenses`: lanza el mensaje con `gastos`, **pero** igual intentó guardar ingresos y los demás meses.
- Fallan gastos e ingresos: el mensaje lista ambos, sin repetir nombres.
- Falla el borrado de obsoletos (`gastos eliminados`, `ingresos eliminados`, `bolsillos eliminados`).
- Falla `monthly_records`: lanza ese error original (no se sigue).
- `concept_map` o `learned_category_map` fallan: **no** lanza (son opcionales).
- Lista de gastos vacía: no borra nada en la nube.
- `userId` vacío lanza `Invalid userId format`.

## Criterios

- [ ] Al menos 10 pruebas.
- [ ] `typecheck`, `test:unit`, `build` en verde; `npx eslint` del archivo sin errores ni advertencias.
- [ ] `git diff --stat main...HEAD` lista solo el archivo permitido.
