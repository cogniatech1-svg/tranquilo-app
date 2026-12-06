# TASK-007: Nombres accesibles en los botones de solo ícono

| Campo       | Valor                         |
| ----------- | ----------------------------- |
| Responsable | Codex                         |
| Revisa      | Claude                        |
| Rama        | `task/007-nombres-accesibles` |
| Reglas      | `AGENTS.md` §3, §7            |

## Objetivo

Los botones que solo tienen un ícono (el "+" de nuevo movimiento, el menú, editar y borrar) no tienen nombre
accesible: los lectores de pantalla no los anuncian y las pruebas no pueden encontrarlos por nombre.

## Archivos permitidos

- `screens/DashboardScreen.tsx`, `screens/TransactionsScreen.tsx`, `screens/InvestmentsScreen.tsx`
- `components/TransactionItem.tsx`
- `e2e/guest-flows.spec.ts`

Fuera de alcance: estilos, textos visibles, lógica y cualquier otro archivo. Muchos archivos usan finales de línea
CRLF: edita en el sitio, no los reescribas.

## Qué hacer

Agregar `aria-label` en español a cada botón de solo ícono de esos archivos: "Nuevo movimiento" (el "+"), "Menú",
"Editar" y "Eliminar" (en Movimientos, en Inversiones, y en cada pago). Si un botón de edición o borrado está dentro
de una fila con un nombre, usa uno que lo distinga (por ejemplo "Editar {concepto}"). No cambiar nada visible.

En `e2e/guest-flows.spec.ts`, el `REVISAR` sobre el botón "+" se resuelve: localízalo por su nombre accesible y borra
el comentario.

## Criterios de aceptación

- [ ] Todo botón de solo ícono de los cuatro archivos de la app tiene `aria-label`.
- [ ] La interfaz se ve igual (sin cambios visuales).
- [ ] `typecheck`, `test:unit`, `build` en verde; `npx playwright test` pasa; `npx eslint` de los archivos tocados
      sin errores ni advertencias nuevas respecto de `main`.
- [ ] `git diff --stat main...HEAD` lista solo archivos permitidos.
