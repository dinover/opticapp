import './commands';

// La interfaz toma el idioma del navegador (el de Cypress suele estar en
// inglés) y los tests verifican textos en español: se fija el español antes
// de que cargue cada página.
Cypress.on('window:before:load', (win) => {
  win.localStorage.setItem('opticapp.lang', 'es');
});

// Deployment Protection de Vercel: si hay secreto de bypass, se agrega el
// header a todo lo que el navegador le pida a la app (el documento, los
// assets y las llamadas a /api). Los cy.request lo agregan por su cuenta
// (bypassHeaders() en commands.ts) porque no pasan por cy.intercept.
beforeEach(() => {
  const secret = Cypress.env('vercelBypass');
  if (!secret) return;
  const origin = new URL(Cypress.config('baseUrl') as string).origin;
  cy.intercept({ url: `${origin}/**` }, (req) => {
    req.headers['x-vercel-protection-bypass'] = secret;
  });
});
