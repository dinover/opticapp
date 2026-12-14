# E2E con Cypress

Dos suites, mismo framework, distinto propósito:

| Suite | Dónde vive | Cuándo corre | Qué cubre |
|---|---|---|---|
| **Sanity** | `cypress/e2e/sanity/` | Automático, después de cada deploy exitoso en Vercel ([.github/workflows/sanity.yml](../.github/workflows/sanity.yml)) | Los flujos básicos: login/logout, navegación por las secciones principales, alta de cliente + producto + venta. Rápida (unos pocos minutos) y no destructiva. |
| **Regression** | `cypress/e2e/regression/` | Manual, desde la pestaña **Actions** de GitHub → *Regression E2E* → *Run workflow* ([.github/workflows/regression.yml](../.github/workflows/regression.yml)) | CRUD completo y validaciones de cada entidad, alta de óptica y aprobación/rechazo del admin, equipo, cambio de contraseña, control de acceso por rol, 404. Más lenta y con acciones más invasivas (crea solicitudes reales, usa la cuenta admin). |

Además, **las dos suites corren en cada push** en el job `e2e` de [.github/workflows/ci.yml](../.github/workflows/ci.yml), contra la app levantada en el propio runner (Postgres vacío, backend sirviendo el frontend compilado). Ese job no depende de Vercel, de Supabase ni de ningún secret: crea su propia cuenta QA con [`cypress/scripts/create-qa-account.mjs`](scripts/create-qa-account.mjs). Si falla ahí, el problema es de la app o del test; si pasa ahí y falla contra Vercel, es de configuración del deploy (protección, secrets, base de datos).

## Correr localmente

Con la app completa local (backend + frontend compilado, igual que el job `e2e` del CI):

```bash
npm run build --prefix frontend
DATABASE_URL=postgresql://... JWT_SECRET=... ADMIN_PASSWORD=... PORT=3001 npx tsx src/index.ts &
BASE_URL=http://localhost:3001 QA_USERNAME=qa_local QA_PASSWORD=qa-local-123 \
  ADMIN_USERNAME=admin ADMIN_PASSWORD=<el de ADMIN_PASSWORD> node cypress/scripts/create-qa-account.mjs
CYPRESS_BASE_URL=http://localhost:3001 CYPRESS_QA_USERNAME=qa_local CYPRESS_QA_PASSWORD=qa-local-123 npm run test:e2e:sanity
```

O con el frontend en modo dev:

```bash
# contra el frontend local (npm run dev en /frontend, puerto 5173 por default)
CYPRESS_QA_USERNAME=optica_prueba CYPRESS_QA_PASSWORD=prueba123 npm run test:e2e:sanity

# con la UI interactiva de Cypress
CYPRESS_QA_USERNAME=optica_prueba CYPRESS_QA_PASSWORD=prueba123 npm run cypress:open
```

`CYPRESS_BASE_URL` es opcional en local (default `http://localhost:5173`); en CI la pone cada workflow.

## Cuentas necesarias

Ambas suites corren contra una app real (local o desplegada), así que necesitan cuentas reales, no mocks.

### Cuenta QA (`CYPRESS_QA_USERNAME` / `CYPRESS_QA_PASSWORD`)

Una cuenta `owner` dedicada, separada de cualquier óptica real. Se crea una sola vez desde `/request-user` como cualquier óptica nueva.

**Importante — la licencia vence:** como cualquier cuenta, arranca en trial (7 días) y si el admin la aprueba pasa a activa (30 días). Si vence, la API empieza a devolver 403 en todo y el Sanity se rompe *sin que haya ningún bug real* — se decidió conscientemente no automatizar esto (ver decisión abajo), así que hay que **renovarle la licencia a mano desde `/admin` antes de que venza** (recomendado: aprobarla para que quede en modo activo de 30 días en vez de trial de 7, y poner un recordatorio mensual para extenderla).

Si el Sanity empieza a fallar en el paso de login con "Tu período de prueba... ha vencido" o "Tu licencia ha vencido", es este el motivo — no un bug de la app.

Cuando el login por API falla, el error del test dice la causa probable según la respuesta: 401 de Vercel (falta el secreto de bypass), 401 de la app (secrets de usuario/contraseña mal o la cuenta no existe en esa base), 403 (licencia vencida), 429 (rate limit) o 5xx (backend sin base de datos, p. ej. Supabase pausado).

### Cuenta admin (`CYPRESS_ADMIN_USERNAME` / `CYPRESS_ADMIN_PASSWORD`)

Solo la usa Regression (aprobar/rechazar solicitudes, listar usuarios). Es el admin real del sistema. Los tests que la usan (`request-user-flow.cy.ts`) están escritos para operar **solo sobre las solicitudes que ellos mismos crean** (las ubican por su username único, nunca "la primera pendiente" de la lista), así que no deberían tocar solicitudes de clientes reales — pero al correr Regression con esta cuenta, tené en cuenta que tiene los mismos permisos que el admin real.

## Secrets de GitHub a configurar

En el repo → Settings → Secrets and variables → Actions:

```bash
gh secret set CYPRESS_QA_USERNAME
gh secret set CYPRESS_QA_PASSWORD
gh secret set CYPRESS_ADMIN_USERNAME     # solo Regression
gh secret set CYPRESS_ADMIN_PASSWORD     # solo Regression
gh secret set CYPRESS_PRODUCTION_URL     # solo Regression: https://opticapp-frontend.vercel.app
gh secret set VERCEL_AUTOMATION_BYPASS_SECRET
```

Sanity no necesita `CYPRESS_PRODUCTION_URL`: la toma del evento `deployment_status` que dispara Vercel en cada deploy.

### Deployment Protection de Vercel (`VERCEL_AUTOMATION_BYPASS_SECRET`)

Sanity corre contra la URL propia de cada deploy (`opticapp-<hash>-<equipo>.vercel.app`), y Vercel protege esas URLs por defecto: sin autenticarse, todo devuelve 401 con la pantalla de login de Vercel. Por eso Sanity falló en todos los deploys hasta que se agregó esto.

Para habilitarlo: en Vercel → el proyecto → **Settings → Deployment Protection → Protection Bypass for Automation**, generar el secreto y guardarlo en GitHub como `VERCEL_AUTOMATION_BYPASS_SECRET`. Los tests lo mandan en el header `x-vercel-protection-bypass` en todos los pedidos (los del navegador vía un `cy.intercept` global en `support/e2e.ts`, los `cy.request` vía `bypassHeaders()` en `support/commands.ts`). Si no está configurado no se manda nada, así que local y el job `e2e` del CI funcionan igual.

## Un límite a tener en cuenta: el rate limit de `/login` y `/request-user`

El backend limita `/api/auth/login`, `/api/auth/request-user` y el cambio de contraseña a 20 pedidos cada 15 minutos **por IP**, entre los tres (`authLimiter` en [src/routes/auth.ts](../src/routes/auth.ts)). Es una protección real contra fuerza bruta, no algo que haya que esquivar.

Para no gastar ese cupo de más, `cy.apiLogin` guarda el token de cada cuenta en una caché que vive en el proceso de Cypress (ver `setupNodeEvents` en `cypress.config.ts`) y se comparte entre todos los specs de la corrida: la cuenta QA y la admin se loguean por API **una sola vez por corrida**. Los tests que prueban el login en sí (`loginUI`) siguen pegándole al endpoint real, como corresponde.

Con eso, una corrida completa de Regression usa unos 17 de los 20 pedidos y Sanity unos 3. Consecuencias prácticas:

- No corras Regression dos veces seguidas desde la misma IP sin esperar 15 minutos, ni Sanity y Regression juntas contra el mismo backend: la segunda se queda sin cupo y falla con 429 (el error del test lo dice).
- Por eso el job `e2e` del CI corre cada suite en un runner propio, y reinicia el backend después de crear la cuenta QA (el contador vive en memoria).
- Si agregás tests que hagan login o registro por la UI, contá que cada uno gasta cupo.

## Decisiones de diseño (y por qué)

- **Trigger de Sanity = `deployment_status`, no `push`.** Un `push` a `main` dispara el build de Vercel, pero no espera a que termine; correr los tests ahí probaría la versión anterior de la app. `deployment_status` llega recién cuando el deploy ya está listo, con la URL exacta.
- **Los asserts verifican el resultado, no solo que algo aparezca en pantalla.** Después de crear o editar algo por la UI, los tests confirman vía API lo que quedó guardado (precio, stock, ficha óptica, total de la venta). Las búsquedas se prueban con un registro "señuelo" que el filtro tiene que dejar afuera, esperando la respuesta del filtro antes de mirar la tabla (mientras carga, la tabla muestra filas skeleton y cualquier "no existe" pasaría solo). Navegación falla si alguna llamada a la API devuelve 5xx aunque la pantalla se vea bien.
- **Datos de prueba únicos y con limpieza.** Cada test genera nombres únicos (`uniqueName()` en `cypress/support/testData.ts`) y borra lo que crea en un `after()` — vía API, no UI, para que la limpieza no dependa de que el resto del test haya pasado.
- **Licencia de la cuenta QA: renovación manual, no un `license_type` que nunca vence.** Se evaluó marcar la cuenta con un `license_type` especial en la base para que nunca expire (la función `getLicenseStatus()` solo bloquea `'trial'` y `'active'`, así que cualquier otro valor ya pasa siempre). Se descartó a favor de renovarla a mano — ver la nota de arriba para no dejar que esto rompa Sanity en silencio.
- **`request-user-flow.cy.ts` vive solo en Regression.** Cada corrida crea una óptica y un usuario reales (soft-delete al final, no hay borrado físico), así que no tiene sentido correrlo en cada deploy.
