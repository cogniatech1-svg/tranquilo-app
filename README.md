# Tranquilo — Finanzas Personales

> "Ajustes pequeños para llegar tranquilo a fin de mes."

Tranquilo es una PWA (Progressive Web App) de finanzas personales diseñada para Latinoamérica. Permite registrar gastos e ingresos, gestionar bolsillos de presupuesto, hacer seguimiento de inversiones y visualizar el estado financiero del mes y del año con un sistema de semáforo visual.

---

## Características

- **Semáforo visual**: el hero de Inicio cambia de color según el estado del mes
  - Verde → el gasto va dentro de lo esperado a la fecha (`día / días del mes × presupuesto`)
  - Ámbar → el gasto supera lo esperado a la fecha, pero no el presupuesto
  - Rojo → el gasto supera el presupuesto, o los bolsillos asignan más que el presupuesto
- **Bolsillos de presupuesto**: categorías con presupuesto propio que el usuario crea, edita y elimina. En Inicio cada bolsillo se despliega para ver sus gastos
- **Ingresos**: ingreso mensual fijo e ingresos extra. Un ingreso extra se guarda en el mes de la fecha elegida, también si es un mes anterior
- **Inversiones**: inversiones con valor total opcional e intereses, y sus pagos (abonos). Se pueden crear, editar y borrar
- **Arrastre entre meses**: balance acumulado de los meses anteriores
- **Historial y balance anual**: en Presupuesto
- **Insights**: avisos y proyecciones en Inicio
- **Exportar e importar**: exportación a CSV; importación desde CSV
- **Registro por voz** de gastos e ingresos (según soporte del navegador)
- **Países**: Colombia, México y Chile
- **Cuenta**: Google o correo y contraseña, con sincronización entre dispositivos
- **Modo sin cuenta**: la app funciona sin iniciar sesión
- **Instalable** como PWA

---

## Pantallas

| Pestaña     | Qué muestra                                                                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inicio      | Disponible del presupuesto, bolsillos desplegables, avisos del mes y botón de nuevo movimiento                                                      |
| Movimientos | Lista de gastos e ingresos agrupados por día                                                                                                        |
| Presupuesto | Ingresos, presupuesto, ahorro disponible, bolsillos, gráfico de gasto por bolsillo, Historial, Balance anual, inversiones del mes y disponible real |
| Inversiones | Portafolio, inversiones y pagos                                                                                                                     |
| Perfil      | Datos del perfil, seguridad, datos y cuenta, preferencias y textos legales                                                                          |

---

## Reglas de cálculo

### Pagos de inversión

Se guardan aparte de los gastos (no necesitan un bolsillo). Los del mes activo se restan del ingreso disponible, y Presupuesto los lista en "Inversiones del mes". **No registrar el mismo pago también como gasto**: se descontaría dos veces.

### Balance acumulado y Total disponible

```
Balance acumulado = Σ (ingreso + ingresos extra − gastos − pagos de inversión) de los meses anteriores
Total disponible  = ingresos del mes (ya sin los pagos de inversión del mes) + balance acumulado
```

- El "ahorro programado" no se resta del acumulado: es una intención, no dinero que salió.
- Un mes anterior que solo tiene pagos de inversión también se descuenta.
- **"Total disponible" no resta los gastos del mes activo.** Registrar un gasto no cambia esa cifra durante ese mes; se refleja en el acumulado de los meses siguientes.

### Bolsillos entre meses

- Un mes nuevo hereda los bolsillos (nombres, íconos y presupuestos) del mes anterior más cercano que los tenga, también de diciembre a enero.
- La herencia vive en `lib/monthRecord.ts` (`getOrCreateMonth` e `inheritPockets`). Usar esas funciones al crear un registro de mes.
- Si un mes quedó sin bolsillos, Presupuesto ofrece **"Traer bolsillos del mes anterior"**. Nunca reemplaza bolsillos existentes.
- Como consecuencia, si se borran todos los bolsillos de un mes, el mes siguiente los toma del último mes que los tenga.
- Al borrar un bolsillo, sus gastos pasan a "sin categoría" y siguen contando como gasto.

### Balance anual

Un resumen por cada año con datos: ingresos, gastos, inversiones, balance, gasto promedio por mes (sobre los meses con datos), mes de mayor gasto y gasto por bolsillo (agrupado por nombre). Es solo lectura. En enero se abre por defecto el año anterior.

---

## Limitaciones conocidas

- Al **editar** un ingreso extra y cambiarle la fecha a otro mes, se queda en el mes que se está viendo (al crear uno nuevo sí se respeta la fecha).
- El **Historial** muestra hasta 6 meses y sus cifras no restan los pagos de inversión; el Balance anual y el acumulado sí.
- Las deudas o el dinero comprometido no tienen un registro propio.

---

## Stack técnico

| Capa                 | Tecnología                        |
| -------------------- | --------------------------------- |
| Framework            | Next.js 16 (App Router)           |
| UI                   | React 19 + TypeScript             |
| Estilos              | Tailwind CSS 4                    |
| Fuente               | Geist (Vercel)                    |
| Íconos               | Componente propio (SVG) y emojis  |
| Almacenamiento local | localStorage (cache/fallback)     |
| Backend              | Supabase (PostgreSQL + Auth)      |
| Deploy               | Vercel + Cloudflare Pages         |
| Pruebas              | Vitest                            |
| PWA                  | Service Worker + Web App Manifest |

---

## Estructura del proyecto

```
tranquilo/
├── app/
│   ├── page.tsx              # Raíz de la app: estado global, auth y lógica principal
│   ├── layout.tsx            # Layout HTML, metadatos PWA y registro del SW
│   ├── globals.css           # Estilos globales
│   ├── api/delete-account/   # Borrado de cuenta (build de Vercel)
│   ├── auth/callback/        # Callback OAuth de Supabase
│   └── privacy/ terms/ reset-password/
├── screens/
│   ├── WelcomeScreen         # Bienvenida: registro, inicio de sesión y modo sin cuenta
│   ├── OnboardingScreen      # Primera configuración
│   ├── LoginScreen           # Correo y contraseña
│   ├── DashboardScreen       # Inicio
│   ├── TransactionsScreen    # Movimientos
│   ├── BudgetScreen          # Presupuesto, Historial y Balance anual
│   ├── InvestmentsScreen     # Inversiones y pagos
│   ├── ProfileScreen         # Perfil y ajustes
│   ├── RecoveryScreen        # Recuperación de datos
│   └── DataRestoreScreen     # Restauración desde archivo
├── components/
│   ├── ui/                   # Componentes base (Card, Icon, ProgressBar…)
│   ├── AddExpenseSheet       # Hoja para gastos e ingresos (con voz)
│   ├── PocketCard            # Tarjeta de bolsillo
│   ├── InsightDonut          # Gráfico de dona
│   └── BottomNavigation      # Navegación inferior
├── lib/
│   ├── supabase.ts           # Cliente Supabase: carga y guardado
│   ├── financialEngine.ts    # Lógica financiera centralizada (NO MODIFICAR)
│   ├── carryOver.ts          # Balance acumulado entre meses
│   ├── monthRecord.ts        # Creación de meses y herencia de bolsillos
│   ├── yearlyBalance.ts      # Balance anual
│   ├── insightsEngine.ts     # Avisos e Historial
│   ├── investmentEngine.ts   # Cálculos de inversiones
│   ├── dataMigration.ts      # Reparación y normalización de datos
│   ├── hooks/                # useInvestments, useSpeechRecognition
│   ├── types.ts, types/      # Tipos compartidos
│   ├── config.ts             # Diseño, colores y países
│   ├── utils.ts              # Formato, lectura de montos y fechas
│   └── __tests__/            # Pruebas unitarias
├── functions/api/            # Cloudflare Pages Function de borrado de cuenta
├── scripts/                  # Utilidades y pruebas e2e
└── public/                   # Manifest, Service Worker, headers e íconos
```

> **`public/` es público:** todo archivo que se ponga ahí se descarga desde la web sin iniciar sesión. No guardar exportaciones ni datos reales.

---

## Desarrollo local

```bash
# Instalar dependencias
npm install

# Iniciar servidor de desarrollo
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000) en el navegador.

Variables de entorno requeridas en `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
```

---

## Validación

```bash
npm run typecheck
npm run test:unit
npm run build
npm run lint
```

El hook de pre-commit corre ESLint y Prettier sobre los archivos modificados, además de typecheck y pruebas. `npm run lint` sobre todo el repositorio todavía reporta errores antiguos.

Las pruebas manuales se hacen en modo sin cuenta y con datos ficticios.

### Flujo de cambios

1. Una rama por cambio, con una sola responsabilidad.
2. Fusionar a `main` con `git merge --no-ff`.
3. Para deshacer un cambio publicado: `git revert -m 1 <commit del merge>`. Revierte código, no datos.

---

## Deploy

El proyecto está conectado a **dos** plataformas, ambas desplegando automáticamente desde `main`:

```bash
git add .
git commit -m "descripción del cambio"
git push
```

- **Vercel** — `https://tranquilo-app.vercel.app` — build híbrido normal de Next.js (`next build`). El endpoint `/api/delete-account` corre como Route Handler (`app/api/delete-account/route.ts`).
- **Cloudflare Pages** (`tranquilo-cloudflare`) — `https://tranquilo-cloudflare.pages.dev` — export estático (`STATIC_EXPORT=1 npm run build` → `out/`). El mismo endpoint de borrado de cuenta corre como Pages Function (`functions/api/delete-account.ts`, port 1:1 del Route Handler) porque el export estático no admite rutas de servidor dentro de `app/`. Los headers/CSP de `next.config.ts` no aplican en export estático, por eso se replican en `public/_headers`.

Un push a `main` actualiza **ambas** plataformas a la vez — no hay forma de desplegar solo una sin usar una rama distinta. Para probar cambios de Cloudflare sin tocar producción, trabajar en una rama y pushearla: tanto Vercel como Cloudflare Pages generan automáticamente una vista previa (`*.pages.dev` / preview de Vercel) para cualquier rama que no sea `main`.

Validación local del lado de Cloudflare antes de un cambio sensible (ver `scripts/e2e/delete-account.mjs`):

```bash
STATIC_EXPORT=1 npm run build
npx wrangler pages dev out --port 8788
node scripts/e2e/delete-account.mjs   # usa una cuenta de prueba sintética, autolimpiable
```

### Cómo confirmar que un cambio llegó a producción (sin depender de ningún panel)

Después de un push a `main`, para saber si el sitio ya sirve el commit nuevo — en Vercel o en Cloudflare Pages — sin esperar a que termine el build en el dashboard:

```bash
# 1. Sacar la lista de chunks JS que carga la página
curl -s https://<dominio>/ | grep -oE '/_next/static/chunks/[a-zA-Z0-9_-]+\.js' | sort -u

# 2. Buscar en esos chunks una cadena que solo exista en el código nuevo
#    (un texto de UI agregado, el nombre de una variable/función nueva, etc.)
for f in <lista-de-hashes>; do
  curl -s "https://<dominio>/_next/static/chunks/$f.js" | grep -o "texto o función distintiva" && echo "$f: encontrado"
done
```

Esto confirma el **servidor** — no confirma que un dispositivo específico esté viendo esa versión (ver siguiente sección).

### El servidor está actualizado pero un celular/PWA sigue mostrando la versión vieja

Tranquilo es una PWA con Service Worker (`public/sw.js`), que decide qué mostrar sin ir siempre a buscar la versión nueva. Si confirmaste con el método de arriba que el servidor tiene el cambio pero un dispositivo no lo refleja, probar en este orden:

1. **Cerrar la app por completo** (quitarla de apps recientes, no solo salir) y reabrirla — fuerza una navegación fresca.
2. **Borrar caché desde Chrome, no desde el sistema operativo.** El "Borrar caché" de Android (Ajustes → Apps → Info de la app) no siempre alcanza el Cache Storage del Service Worker. Hace falta: Chrome → barra de direcciones → ícono de candado/ⓘ → "Configuración del sitio" → "Borrar y restablecer". Esto sí borra el Service Worker y su caché para ese origen. Como los datos reales viven en Supabase (no solo en el dispositivo), esto no debería perder información de una cuenta autenticada.
3. **Probar en una pestaña de incógnito.** Si el problema persiste incluso ahí (sin caché, sin cookies previas), el problema no es la caché del dispositivo — puede ser una capa de red intermedia.
4. **Revisar "Ahorro de datos" / "Data Saver" / "Lite mode" en Chrome** (Ajustes → Ahorro de datos). Cuando está activo, Chrome enruta el tráfico por servidores de compresión de Google que tienen su propia caché, independiente del dispositivo — por eso puede sobrevivir incluso a incógnito y a borrar caché. Desactivarlo y volver a probar.
5. Si nada de esto resuelve, pedir una captura de pantalla con la barra de direcciones visible junto al contenido — para descartar que se esté visitando una URL distinta (ej. una vista previa vieja) por autocompletado del navegador.

---

## Dónde está cada cosa

Este README es público: aquí solo van nombres y rutas, nunca claves ni correos.

| Qué                               | Dónde está                                                                                                         | Para qué se usa                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Código                            | GitHub, repositorio `cogniatech1-svg/tranquilo-app`, rama `main`                                                   | Fuente de todo. Un push a `main` despliega a Vercel y a Cloudflare                       |
| App en producción (la que se usa) | Cloudflare Pages, proyecto `tranquilo-cloudflare`, `https://tranquilo-cloudflare.pages.dev`                        | La que se instala en el celular desde Chrome ("Instalar aplicación")                     |
| Despliegue de respaldo            | Vercel, proyecto `tranquilo-app`, `https://tranquilo-app.vercel.app`                                               | Ya no se usa; sigue desplegando desde `main`                                             |
| Base de datos y cuentas           | Supabase, organización `cognia` (plan gratuito), proyecto **Tranquilo**, ID `ktzuofbztpejwfagbmkm`, región East US | Gastos, bolsillos, ingresos, usuarios y reglas recurrentes                               |
| Editor de SQL                     | Supabase → proyecto Tranquilo → **SQL Editor**                                                                     | Aquí se pegan las migraciones de `supabase/migrations/`                                  |
| Migraciones SQL                   | `supabase/migrations/` y `scripts/rls_*.sql`                                                                       | Cambios de la base. **No se aplican solos**: se pegan a mano en el SQL Editor            |
| Claves y variables                | `.env.local` en tu PC (no está en Git); en Vercel y en Cloudflare Pages, sección de variables de entorno           | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| Tareas delegadas a Codex          | `docs/tasks/` (índice en `docs/tasks/README.md`)                                                                   | Una especificación por tarea y su estado                                                 |
| Reglas para agentes               | `AGENTS.md` y `CLAUDE.md`                                                                                          | Qué se puede y qué no se puede tocar                                                     |

Notas:

- **Cuenta de Supabase:** el proyecto está en la cuenta principal de CognIA, la misma de Rumbo. La app de gimnasio (`gym-app`) usa **otra** cuenta de Supabase, así que no aparece ahí. Si al entrar solo ves "Gym-app", estás en la cuenta equivocada. Inicia sesión con la otra.
- **Tablas que usa la app:** `users`, `monthly_records`, `pockets`, `expenses`, `extra_incomes`, `investments`, `investment_payments`, `concept_map`, `learned_category_map` y `recurring_rules`. Todas tienen seguridad por fila (RLS): cada persona solo ve lo suyo.
- **Cloudflare:** en "Workers & Pages" existe además un **Worker** llamado `tranquilo-app` cuyos builds siempre fallan. No es el sitio: el que funciona es el proyecto **Pages** `tranquilo-cloudflare`. No los confundas.
- **Cómo aplicar una migración:** abre el archivo `.sql`, copia todo, pégalo en el SQL Editor de Supabase y presiona **Run**. Debe responder "Success". Si dice que algo ya existe, ya estaba aplicada.

---

## Datos y privacidad

Los datos se guardan en **Supabase** (PostgreSQL) y en `localStorage` como caché y respaldo.

- **Con cuenta:** se sincronizan entre dispositivos.
- **Sin cuenta:** la app genera un identificador de invitado y **también envía los datos a Supabase** con ese identificador. Sin él no se recuperan desde otro dispositivo. Al crear una cuenta, se migran a ella.
- `localStorage` es independiente por dirección: cada dominio y cada app instalada pueden tener su propia copia.
- Si el guardado falla, la app muestra "Error de sincronización". "✓ Sync" indica la hora del último guardado sin error.

Tablas que usa la app: `users`, `monthly_records`, `pockets`, `expenses`, `extra_incomes`, `investments`, `investment_payments`, `concept_map` y `learned_category_map`.

---

## Cambios Recientes

### Septiembre a noviembre 2026

**Inversiones y presupuesto**

- Los pagos de inversión se ven y se descuentan en Presupuesto sin crear un bolsillo
- Corregido el ingreso mostrado cuando la inversión superaba el ingreso base
- El balance acumulado descuenta los pagos de inversión de los meses anteriores
- Edición de inversiones y de sus pagos

**Bolsillos y meses**

- Las rutas que crean un mes heredan los bolsillos. Antes, agregar un bolsillo en un mes nuevo dejaba el mes solo con ese
- Un mes cargado sin bolsillos ya no deja sus gastos como "sin categoría"
- Botón para traer los bolsillos a un mes que quedó vacío
- Un ingreso extra se guarda en el mes de su fecha

**Pantallas**

- Balance anual en Presupuesto
- El Historial pasó de Perfil a Presupuesto
- Los bolsillos se despliegan en Inicio; se quitaron las listas duplicadas de Movimientos y Presupuesto
- Botón "+" en Inicio (no estaba conectado)
- Más contraste en los grises de Inversiones

**Nota sobre las hojas inferiores (17 de septiembre).** Se cambiaron las clases `translate-y-*` por `transform` en línea. La causa anotada en el commit `b90c29a` (que Tailwind no generaba ese CSS) **es incorrecta**: Tailwind 4 aplica esas clases con la propiedad `translate`, no con `transform`, y el CSS sí se genera. El bloqueo medido fue muy probablemente un efecto del navegador de pruebas oculto, que no completa las transiciones; no está demostrado que ocurriera en un dispositivo real. El cambio se mantiene. Al verificar posiciones, revisar con la ventana visible.

---

### Fix: Ciclo de vida de bolsillos — eliminación persistente (Julio 2026)

**Problema:** Los bolsillos eliminados por el usuario se volvían a crear automáticamente al recargar la app. En algunos casos, incluyendo bolsillos personales del equipo de desarrollo (hardcodeados como defaults).

**Causa raíz:**
Dos bugs encadenados:

1. `ensurePocketsComplete()` en `lib/dataMigration.ts` se ejecutaba en cada `initializeApp`, añadiendo cualquier bolsillo de `DEFAULT_POCKETS` que no estuviera presente en el mes — reinterpretando la eliminación del usuario como corrupción de datos.

2. En `lib/supabase.ts`, `saveUserData` guardaba `null` (en vez de `'[]'`) cuando el array de bolsillos estaba vacío. Al recargar, `null` activaba el fallback a la tabla global de pockets, reconstruyendo bolsillos desde datos antiguos.

**Solución (2 commits, rama `feature/pocket-lifecycle-fix`):**

_Commit 1 — `lib/dataMigration.ts` + `app/page.tsx`:_

- `ensurePocketsComplete` ahora solo normaliza IDs y deduplica; nunca agrega bolsillos faltantes
- Todos los fallbacks a `DEFAULT_POCKETS` en `page.tsx` eliminados; un array vacío es estado legítimo

_Commit 2 — `lib/supabase.ts`:_

- `saveUserData` serializa siempre `pockets_data`, incluso para `[]` → distingue "mes sin bolsillos" (estado legítimo) de "fila legacy sin columna" (null)
- El fallback a la tabla global solo aplica cuando `pockets_data IS NULL` (filas anteriores a la fix), nunca cuando es `'[]'`

**Escenarios validados:** 6 escenarios funcionales con cuenta de prueba (Jul–Feb 2025–2026):

1. Herencia exacta: bolsillo eliminado en mes A no aparece en mes B ✅
2. Bolsillo nuevo en mes A → heredado en mes B ✅
3. Bolsillo eliminado en mes A → NO recreado en mes B ✅
4. Presupuesto editado en mes A → heredado exactamente en mes B ✅
5. Cruce de año (Diciembre → Enero) ✅
6. Mes con cero bolsillos persiste como `'[]'` en Supabase tras reload ✅

**Archivos modificados:**

- `lib/dataMigration.ts` — eliminar lógica de re-siembra en `ensurePocketsComplete` y `repairMonthRecord`
- `app/page.tsx` — eliminar 5 referencias a `DEFAULT_POCKETS` / `getEmptyPocketsStructure`
- `lib/supabase.ts` — corregir serialización de `pockets_data` y condición de fallback

---

### Fix: Navegación de meses en Presupuesto (Mayo 2026)

**Problema:** El usuario no podía avanzar del mes de abril a mayo en la pestaña Presupuesto.

**Causa raíz:** La sincronización con el backend sobrescribía el estado React `currentMonth` con datos guardados ("2026-04"). `currentMonth` debe representar siempre el mes actual del sistema operativo, no un valor almacenado.

**Solución:** No restaurar `currentMonth` desde el backend al iniciar la app.

**Archivos modificados:** `app/page.tsx` — 1 línea comentada
