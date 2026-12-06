# TASK-006: Que la reparación de datos no pierda meses ni bolsillos

| Campo       | Valor                                       |
| ----------- | ------------------------------------------- |
| Responsable | Codex                                       |
| Revisa      | Claude                                      |
| Rama        | `task/006-reparacion-datos`                 |
| Reglas      | `AGENTS.md` §3, §4, §5, §7 · `CLAUDE.md` §4 |

## Contexto

Las pruebas de TASK-002 dejaron dos hallazgos marcados con `// REVISAR:` en `lib/__tests__/dataMigration.test.ts`.
La reparación corre cada vez que se abre la app, así que un fallo ahí pierde datos reales.

## Qué arreglar (decisiones ya tomadas)

1. **Mes nulo o inválido en `monthlyHistory`.** Hoy un mes `null` (o no objeto) hace que `repairStoredData` falle y se
   pierda todo el historial. Debe repararse como un mes vacío válido (mismos campos que `repairMonthRecord({})`),
   **conservando su clave**, y el resto de meses se repara con normalidad. No lanza error.
2. **Dos bolsillos cuyo id se normaliza igual** (por ejemplo `Hogar` y `hogar`). Hoy se conserva solo el primero y se
   pierde el presupuesto del otro. Debe quedar **un solo bolsillo**: el primero (id, nombre e ícono), con el
   **presupuesto sumado** de los que colisionan. Se avisa con `console.warn`. Los gastos que apuntaban a cualquiera de
   los ids originales quedan en ese bolsillo. Debe ser determinista y no mutar la entrada.

## Archivos permitidos

- `lib/dataMigration.ts` (solo lo necesario para los dos arreglos)
- `lib/__tests__/dataMigration.test.ts`

Fuera de alcance: todo lo demás. No cambiar la firma de ninguna función exportada.

## Criterios de aceptación

- [ ] Las pruebas marcadas `REVISAR` de esos dos casos se reescriben con el comportamiento nuevo y sin el comentario.
- [ ] Pruebas nuevas: mes nulo entre dos meses válidos; varios meses nulos; mes con texto o número; tres bolsillos que
      colisionan; colisión con presupuestos 0; colisión sin gastos y con gastos; entrada sin mutar.
- [ ] Ninguna prueba existente fuera de esos casos cambia.
- [ ] `typecheck`, `test:unit`, `build` en verde; `npx eslint` de los dos archivos sin errores ni advertencias.
- [ ] `git diff --stat main...HEAD` lista solo los dos archivos.
