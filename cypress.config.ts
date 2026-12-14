import { defineConfig } from 'cypress';

export default defineConfig({
  e2e: {
    baseUrl: process.env.CYPRESS_BASE_URL || 'http://localhost:5173',
    supportFile: 'cypress/support/e2e.ts',
    specPattern: 'cypress/e2e/**/*.cy.ts',
    fixturesFolder: 'cypress/fixtures',
    screenshotsFolder: 'cypress/screenshots',
    videosFolder: 'cypress/videos',
    downloadsFolder: 'cypress/downloads',
    defaultCommandTimeout: 10000,
    requestTimeout: 15000,
    responseTimeout: 15000,
    video: false,
    screenshotOnRunFailure: true,
    retries: {
      runMode: 1,
      openMode: 0,
    },
    setupNodeEvents(on) {
      // Caché de logins por API que vive en el proceso de Node de Cypress,
      // así que se comparte entre todos los specs de una misma corrida (el
      // estado del navegador se resetea entre specs, esto no).
      //
      // Por qué hace falta: /api/auth/login tiene un rate limit de 20 pedidos
      // cada 15 minutos por IP. Si cada spec se loguea de nuevo con la misma
      // cuenta QA, una corrida completa de Regression supera el límite y los
      // últimos specs fallan con 429 sin que haya ningún bug. Con la caché,
      // cada cuenta se loguea por API una sola vez por corrida; los tests que
      // prueban el login en sí (loginUI) siguen pegándole al endpoint real.
      const authCache = new Map<string, unknown>();
      on('task', {
        'authCache:get': (key: string) => authCache.get(key) ?? null,
        'authCache:set': ({ key, value }: { key: string; value: unknown }) => {
          authCache.set(key, value);
          return null;
        },
      });
    },
    env: {
      // Credenciales de la cuenta 'owner' dedicada a QA. Nunca hardcodear
      // valores acá: se inyectan como CYPRESS_QA_USERNAME / CYPRESS_QA_PASSWORD
      // (Cypress mapea automáticamente env vars con prefijo CYPRESS_ a Cypress.env()).
      qaUsername: process.env.CYPRESS_QA_USERNAME,
      qaPassword: process.env.CYPRESS_QA_PASSWORD,
      // Credenciales del usuario admin del sistema, solo necesarias para la
      // Regression (aprobar/rechazar solicitudes, gestión de licencias).
      adminUsername: process.env.CYPRESS_ADMIN_USERNAME,
      adminPassword: process.env.CYPRESS_ADMIN_PASSWORD,
      // Secreto "Protection Bypass for Automation" de Vercel. Las URLs de
      // cada deploy (las que recibe Sanity por deployment_status) están
      // protegidas por Vercel Authentication: sin este header, todo request
      // devuelve 401 con la pantalla de login de Vercel y ningún test llega
      // a la app. Vacío = no se manda (local, o dominios sin protección).
      vercelBypass: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
    },
  },
});
