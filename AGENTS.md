# AGENTS.md — Reglas del repositorio Tranquilo

Fuente única de reglas para todo agente que trabaje aquí (Codex, Claude u otro).
Las reglas de estabilidad del producto viven en `CLAUDE.md` y **también obligan a Codex**: léelo completo antes de empezar.
Si una regla de este archivo cambia, cambia **aquí**.

Tranquilo es una app de finanzas con datos reales de personas. Un número equivocado o un dato perdido cuesta
más que una función que falta: estabilidad antes que velocidad.

---

## 1. Antes de empezar una tarea

1. Leer la spec en `docs/tasks/TASK-NNN.md`. Si no hay spec, no se escribe código.
2. Trabajar en la rama `task/NNN-titulo-corto`, en su propio `git worktree` (nunca en la carpeta principal).
3. Tocar **solo** las carpetas y archivos que la spec declara en "Archivos permitidos".
   Si hace falta tocar otro, detenerse y pedir que se actualice la spec. No se resuelve en el cambio.
4. Si la spec es ambigua, se aclara en la spec antes de escribir código.

## 2. Comandos

| Comando                 | Uso                              |
| ----------------------- | -------------------------------- |
| `npm run dev`           | Servidor de desarrollo           |
| `npm run typecheck`     | `tsc --noEmit`                   |
| `npm run test:unit`     | Pruebas unitarias (Vitest)       |
| `npm run build`         | Build de producción              |
| `npx eslint <archivos>` | Lint de los archivos que tocaste |

**Una tarea no está terminada si alguno falla.** `npm run lint` sobre todo el repositorio todavía reporta
errores antiguos que no son tuyos: lo que se exige es **cero errores y cero advertencias nuevas en los archivos que tocaste**.
Gestor de paquetes: solo `npm`. No agregar dependencias sin que la spec lo permita.

## 3. Estilo de código

- TypeScript estricto. Prohibido `any` (usar `unknown` y estrechar).
- Funciones de cálculo **puras**: sin `Date.now()`, sin `localStorage` ni red; reciben todo por parámetro.
- Español neutro en comentarios, textos de la interfaz y commits. Nada de formas rioplatenses.
- Identificadores de código en inglés, como en el resto del proyecto.
- Comentarios solo cuando el motivo no sea evidente.
- **Finales de línea:** muchos archivos usan CRLF (por ejemplo `app/page.tsx`). Edita en el sitio; no reescribas
  archivos completos ni cambies sus finales de línea.

## 4. Lo que NO se toca sin una spec que lo autorice expresamente

- `lib/financialEngine.ts` y `calculateFinancialSnapshot`.
- La estructura de `monthlyHistory` y `lib/types.ts`.
- `lib/supabase.ts`, el flujo de autenticación, la hidratación y la navegación principal.
- La lógica de presupuesto y los cálculos de `lib/carryOver.ts`.

Un mes nuevo se crea **solo** con `getOrCreateMonth` (`lib/monthRecord.ts`), para que herede los bolsillos.
Nunca crear registros de mes a mano.

## 5. Datos

- Nunca borrar datos ni sobrescribir estado persistente de forma automática: nada de `localStorage.clear()`,
  resets automáticos ni "limpiar inconsistencias". Ante una inconsistencia: avisar, registrar y pedir confirmación.
- Antes de cambiar algo de persistencia, sincronización o `monthlyHistory`: respaldo explícito y plan de reversa.
- Las pruebas manuales usan **datos ficticios** y el modo sin cuenta. Nunca datos reales de una persona.

## 6. Seguridad

- Ninguna clave, token ni contraseña en el código, en commits o en archivos de texto.
- **No abrir, imprimir ni copiar `.env.local`.** Solo se mencionan los _nombres_ de las variables.
- `public/` es público: todo lo que esté ahí se descarga sin iniciar sesión. No poner datos, exportaciones ni
  páginas internas en `public/`.
- El repositorio puede ser público: nada que no deba verse desde fuera.

## 7. Definición de terminado

- [ ] Criterios de aceptación de la spec cumplidos, uno por uno.
- [ ] Pruebas nuevas para el comportamiento nuevo.
- [ ] `npm run typecheck`, `npm run test:unit` y `npm run build` en verde.
- [ ] Cero errores y cero advertencias de ESLint en los archivos tocados.
- [ ] Solo se tocaron los archivos permitidos (`git diff --stat main...HEAD`).
- [ ] Cambio de menos de 400 líneas, una tarea por rama.
- [ ] Nota final: qué se probó y qué **no** se pudo probar.

Un cambio no está "resuelto" hasta que la persona responsable lo pruebe en su celular y lo confirme (`CLAUDE.md` §21).

## 8. Si algo falla

Si una prueba falla por una causa que no entiendes, no la desactives ni relajes la comparación: describe qué
pasa y pregunta. Si encuentras un problema ajeno a la tarea, anótalo en la nota final; no lo arregles en el mismo cambio.

## 9. Roles y ciclo de trabajo

| Quién                   | Rol                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude**              | **Dirige el trabajo.** Escribe las specs, le envía las tareas a Codex, responde sus preguntas, revisa cada rama contra la spec y este archivo, corre las pruebas, verifica en el navegador y fusiona. No implementa tareas asignadas a Codex. |
| **Codex**               | Implementa tareas acotadas, cada una en su rama y worktree.                                                                                                                                                                                   |
| **Persona responsable** | Define el producto y prueba en el celular. Solo se le consulta lo esencial: dinero o créditos, publicar cambios que alteren lo que ven o guardan los datos reales, borrar datos, cuentas externas y las pruebas en el celular.                |

Ciclo: spec → implementación en rama → revisión de Claude → corrección → pruebas reales → fusión a `main`
con `git merge --no-ff` → despliegue → prueba en el celular.

- Lo que escribe uno lo revisa el otro.
- Codex no aprueba sus propios cambios de persistencia, sincronización, autenticación ni seguridad.
- Un push a `main` despliega a producción (Vercel y Cloudflare). Claude lo hace tras revisar y probar; si el cambio altera
  lo que ven o guardan los datos reales, avisa a la persona al publicarlo y deja el comando para revertirlo.
- Para deshacer un cambio publicado: `git revert -m 1 <commit del merge>`.
- Varias tareas pueden ir en paralelo solo si no tocan los mismos archivos. `app/page.tsx` es el punto donde más
  chocan los cambios: lo toca un solo agente a la vez.
