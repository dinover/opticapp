/// <reference types="cypress" />

export interface AuthPayload {
  token: string;
  user: {
    id: number;
    username: string;
    email: string;
    role: 'admin' | 'owner' | 'user';
    optics_id: number | null;
    license_type?: string;
    trial_expires_at?: string | null;
    license_expires_at?: string | null;
  };
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cypress {
    interface Chainable {
      /** Login contra la API (rápido, sin pasar por el form) y devuelve {token, user}. */
      apiLogin(username: string, password: string): Chainable<AuthPayload>;
      /** Visita `path` ya autenticado como `auth` (localStorage seteado antes de que cargue la SPA). */
      visitAsUser(path: string, auth: AuthPayload): Chainable<AUTWindow>;
      /** Atajo: login por API contra la cuenta QA (env CYPRESS_QA_USERNAME/PASSWORD) y visita `path`. */
      loginAsQA(path?: string): Chainable<AuthPayload>;
      /** Login real a través del formulario de /login (para probar el flujo tal cual lo usa una persona). */
      loginUI(username: string, password: string): Chainable<void>;
      /** Request autenticado a la API. Nunca falla el test por status code: usar la respuesta para assertear. */
      apiRequest<T = any>(
        method: Cypress.HttpMethod,
        path: string,
        body?: any,
        token?: string
      ): Chainable<Cypress.Response<T>>;
      /** Confirma (o cancela) el modal de confirmación (useConfirm/ConfirmProvider). */
      confirmDialog(buttonLabel?: string): Chainable<void>;
      cancelDialog(): Chainable<void>;
    }
  }
}

/**
 * Header del "Protection Bypass for Automation" de Vercel, si está configurado
 * (ver `vercelBypass` en cypress.config.ts). Los requests del navegador lo
 * reciben vía el cy.intercept global de support/e2e.ts; los cy.request no
 * pasan por ahí, así que cada uno lo agrega con esto.
 */
export function bypassHeaders(): Record<string, string> {
  const secret = Cypress.env('vercelBypass');
  return secret ? { 'x-vercel-protection-bypass': secret } : {};
}

/** Traduce una respuesta fallida de /api/auth/login en la causa probable, para
 * que el fallo en CI diga qué arreglar en vez de un "status 401" pelado. */
function explainLoginFailure(username: string, resp: Cypress.Response<any>): string {
  const body = resp.body;
  const apiError = body && typeof body === 'object' ? body.error : undefined;
  const isHtml = typeof body === 'string' && /<html/i.test(body);

  if (resp.status === 401 && isHtml) {
    return (
      `Login de "${username}" bloqueado por la Deployment Protection de Vercel (401 con página HTML). ` +
      'Configurá el secret VERCEL_AUTOMATION_BYPASS_SECRET (Vercel → Settings → Deployment Protection → ' +
      'Protection Bypass for Automation) o corré contra un dominio sin protección.'
    );
  }
  if (resp.status === 401) {
    return (
      `Login de "${username}" rechazado: ${apiError ?? 'credenciales inválidas'}. ` +
      'Revisá los secrets CYPRESS_*_USERNAME / CYPRESS_*_PASSWORD y que la cuenta exista en la base de esta URL.'
    );
  }
  if (resp.status === 403) {
    return (
      `Login de "${username}" bloqueado (403): ${apiError ?? 'sin detalle'}. ` +
      'Si es la licencia de la cuenta QA, renovala desde /admin (ver cypress/README.md).'
    );
  }
  if (resp.status === 429) {
    return (
      `Login de "${username}" frenado por el rate limit de /api/auth (429). ` +
      'Esperá 15 minutos y volvé a correr; no es un bug de la app.'
    );
  }
  if (resp.status >= 500) {
    return (
      `Login de "${username}" falló con ${resp.status}: ${apiError ?? 'sin detalle'}. ` +
      'El backend no está pudiendo atender: lo más común es la base de datos caída ' +
      '(proyecto de Supabase pausado) o DATABASE_URL / JWT_SECRET mal configurados en Vercel.'
    );
  }
  return `Login de "${username}" falló con ${resp.status}: ${apiError ?? JSON.stringify(body).slice(0, 200)}`;
}

Cypress.Commands.add('apiLogin', (username: string, password: string) => {
  expect(username, 'username para el login (¿falta el secret CYPRESS_*_USERNAME?)').to.be.a('string').and.not.be.empty;
  expect(password, 'password para el login (¿falta el secret CYPRESS_*_PASSWORD?)').to.be.a('string').and.not.be.empty;

  // Ver la caché en cypress.config.ts: una sola llamada real a /login por
  // cuenta y por corrida, para no chocar con el rate limit.
  const key = `${username}\u0000${password}`;
  return cy.task('authCache:get', key, { log: false }).then((cached): Cypress.Chainable<AuthPayload> => {
    if (cached) return cy.wrap(cached as AuthPayload, { log: false });

    return cy
      .request({
        method: 'POST',
        url: '/api/auth/login',
        body: { username, password },
        headers: bypassHeaders(),
        failOnStatusCode: false,
        // El body lleva la contraseña: que no quede en el log ni en capturas.
        log: false,
      })
      .then((resp) => {
        if (resp.status !== 200) {
          throw new Error(explainLoginFailure(username, resp));
        }
        const auth = resp.body as AuthPayload;
        return cy.task('authCache:set', { key, value: auth }, { log: false }).then(() => auth);
      });
  });
});

Cypress.Commands.add('visitAsUser', (path: string, auth: AuthPayload) => {
  return cy.visit(path, {
    onBeforeLoad(win) {
      win.localStorage.setItem('token', auth.token);
      win.localStorage.setItem('user', JSON.stringify(auth.user));
    },
  });
});

Cypress.Commands.add('loginAsQA', (path: string = '/dashboard') => {
  return cy.apiLogin(Cypress.env('qaUsername'), Cypress.env('qaPassword')).then((auth) => {
    return cy.visitAsUser(path, auth).then(() => auth);
  });
});

Cypress.Commands.add('loginUI', (username: string, password: string) => {
  cy.visit('/login');
  cy.get('input[type="text"]').first().clear().type(username);
  cy.get('input[type="password"]').first().clear().type(password);
  cy.get('button[type="submit"]').click();
});

Cypress.Commands.add(
  'apiRequest',
  (method: Cypress.HttpMethod, path: string, body?: any, token?: string) => {
    return cy.request({
      method,
      url: `/api${path}`,
      body,
      failOnStatusCode: false,
      headers: { ...bypassHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  }
);

Cypress.Commands.add('confirmDialog', (buttonLabel: string = 'Eliminar') => {
  cy.get('.modal-box').should('be.visible').contains('button', buttonLabel).click();
});

Cypress.Commands.add('cancelDialog', () => {
  cy.get('.modal-box').should('be.visible').contains('button', 'Cancelar').click();
});

export {};
