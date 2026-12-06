# TASK-005: Pruebas end-to-end de los flujos principales (Playwright, sin red real)

| Campo       | Valor                  |
| ----------- | ---------------------- |
| Responsable | Codex                  |
| Revisa      | Claude                 |
| Rama        | `task/005-e2e`         |
| Reglas      | `AGENTS.md` §2, §5, §6 |

## Objetivo

Pruebas de navegador que protejan los flujos que más nos han fallado, en **modo sin cuenta** y con **todas las
llamadas a Supabase interceptadas y simuladas** (`page.route` sobre `**/rest/v1/**` y `**/auth/v1/**`).
Nunca debe tocarse la base real ni dejarse datos en ella.

## Archivos permitidos

- `e2e/**` (nuevo), `playwright.config.ts` (nuevo)
- `package.json` y `package-lock.json`: solo para agregar `@playwright/test` como devDependency y el script `e2e`.
- Se permite el comando `npx playwright install chromium`.
  Fuera de alcance: todo el código de la app. Si una prueba exige cambiar la app, descríbelo en la nota final.

## Flujos a cubrir (con datos ficticios sembrados en `localStorage`)

1. Registrar un gasto con el botón "+" y verlo en Movimientos.
2. Elegir en el calendario el día 1 del mes y comprobar que se guarda con esa fecha.
3. Dos compras idénticas del mismo día se conservan al recargar.
4. Un mes nuevo hereda los bolsillos del anterior (con y sin bolsillo agregado en el mes nuevo).
5. Un pago de inversión baja el "Total disponible" de Presupuesto.
6. Si Supabase responde error al guardar gastos, aparece el aviso "No se guardaron en la nube" y se quita al recuperarse.

## Criterios

- [ ] Los 6 flujos con una prueba cada uno, pasando 3 veces seguidas.
- [ ] Ninguna petición sale a una URL real de Supabase (la prueba falla si pasa).
- [ ] `typecheck`, `test:unit`, `build` en verde; `git diff --stat main...HEAD` solo lista archivos permitidos.
- [ ] La nota final explica cómo correr las pruebas.
