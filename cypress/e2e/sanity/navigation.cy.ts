import type { AuthPayload } from '../../support/commands';

/**
 * Recorre las secciones principales de la app (con la cuenta QA, rol 'owner')
 * y verifica que cada una carga de verdad: el título, los datos de la API sin
 * errores 5xx, y sin la pantalla del ErrorBoundary. No es un chequeo funcional
 * profundo de cada página: eso lo cubre Regression. Acá solo interesa detectar
 * una pantalla rota (bundle roto, ruta que 500, base de datos caída,
 * ErrorBoundary disparado) apenas después de un deploy.
 */
describe('Sanity · Navegación entre secciones', () => {
  // `data` es la llamada principal que hace cada página al montarse: el test
  // espera a que responda bien, así una página que muestra el título pero no
  // puede traer sus datos también falla. /profile no pide nada al cargar.
  const sections: Array<{ path: string; title: string; data?: string }> = [
    { path: '/dashboard', title: 'Dashboard', data: '/api/dashboard/stats*' },
    { path: '/clients', title: 'Clientes', data: '/api/clients?*' },
    { path: '/products', title: 'Productos', data: '/api/products?*' },
    { path: '/sales', title: 'Ventas', data: '/api/sales?*' },
    { path: '/suppliers', title: 'Proveedores', data: '/api/suppliers' },
    // Los reportes se piden a demanda (botón "Vista previa"); al cargar, la
    // página solo trae los proveedores para el filtro.
    { path: '/reports', title: 'Reportes', data: '/api/suppliers' },
    { path: '/profile', title: 'Mi cuenta' },
  ];

  let auth: AuthPayload;

  before(() => {
    cy.apiLogin(Cypress.env('qaUsername'), Cypress.env('qaPassword')).then((a) => (auth = a));
  });

  /** Pantalla del ErrorBoundary (components/ErrorBoundary.tsx): ícono de
   * peligro + "Algo se rompió en esta pantalla". */
  function assertNoErrorBoundary() {
    cy.get('.status-icon-danger').should('not.exist');
    cy.contains(/algo se rompió en esta pantalla/i).should('not.exist');
  }

  sections.forEach(({ path, title, data }) => {
    it(`${path} carga sus datos y muestra "${title}"`, () => {
      // Cualquier 5xx de la API durante la carga es una pantalla rota aunque
      // la UI lo disimule (p. ej. una tabla vacía en vez de los datos).
      const serverErrors: string[] = [];
      cy.intercept('/api/**', (req) => {
        req.on('response', (res) => {
          if (res.statusCode >= 500) serverErrors.push(`${req.method} ${req.url} → ${res.statusCode}`);
        });
      });
      if (data) cy.intercept('GET', data).as('pageData');

      cy.visitAsUser(path, auth);
      cy.get('.page-title', { timeout: 15000 }).should('contain.text', title);

      if (data) {
        // 304 también es éxito: el navegador ya tenía esos datos cacheados
        // (por ETag) de una página anterior.
        cy.wait('@pageData').its('response.statusCode').should('be.lessThan', 400);
      }
      assertNoErrorBoundary();
      cy.then(() => expect(serverErrors, 'respuestas 5xx de la API').to.be.empty);
    });
  });

  it('una ruta que no existe muestra la página 404, no una pantalla en blanco', () => {
    cy.visitAsUser('/esto-no-existe', auth);
    cy.location('pathname').should('eq', '/esto-no-existe');
    cy.contains('h1', 'Esta página no existe').should('be.visible');
    cy.contains('a', 'Volver al inicio').should('have.attr', 'href', '/');
    assertNoErrorBoundary();
  });
});
