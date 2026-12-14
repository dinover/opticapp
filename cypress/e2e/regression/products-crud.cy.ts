import { uniqueName } from '../../support/testData';
import type { AuthPayload } from '../../support/commands';

describe('Regression · Productos (CRUD y validaciones)', () => {
  let auth: AuthPayload;

  before(() => {
    cy.apiLogin(Cypress.env('qaUsername'), Cypress.env('qaPassword')).then((a) => (auth = a));
  });

  beforeEach(() => {
    cy.visitAsUser('/products', auth);
  });

  it('el nombre es obligatorio para crear un producto', () => {
    cy.contains('button', 'Nuevo producto').click();
    cy.get('.modal-box').contains('button', 'Crear producto').click();
    cy.get('#product-name:invalid').should('exist');
  });

  it('no permite precio ni stock negativos', () => {
    cy.contains('button', 'Nuevo producto').click();
    cy.get('#product-name').type(uniqueName('Producto Invalido'));
    cy.get('#product-price').type('-10');
    cy.get('#product-quantity').type('-1');
    cy.get('#product-price:invalid').should('exist');
    cy.get('#product-quantity:invalid').should('exist');
    // Y el form no se manda: no se crea nada.
    cy.get('.modal-box').contains('button', 'Crear producto').click();
    cy.get('.modal-box').should('be.visible');
    cy.apiRequest('GET', `/products?search=${encodeURIComponent('Producto Invalido')}`, undefined, auth.token).then((resp) => {
      expect(resp.body.data, 'ningún producto inválido creado').to.be.empty;
    });
  });

  /** Igual que en clients-crud: espera el request con este término exacto y
   * la tabla ya renderizada (el skeleton de carga no tiene botones, así que
   * un `not.exist` pasaría aunque el filtro no funcionara). */
  function searchAndExpect(term: string, excluded: string) {
    cy.intercept({ method: 'GET', pathname: '/api/products', query: { search: term } }).as('search');
    cy.get('input[aria-label="Buscar productos"]').clear().type(term);
    cy.wait('@search');
    cy.get(`button[aria-label="Editar ${term}"]`).should('exist');
    cy.get(`button[aria-label="Editar ${excluded}"]`).should('not.exist');
  }

  it('crea, edita, busca y elimina un producto de punta a punta', () => {
    const name = uniqueName('Producto CRUD');
    const renamed = `${name} (editado)`;
    // Otro producto que la búsqueda tiene que dejar afuera.
    const other = uniqueName('Producto CRUD Otro');
    cy.apiRequest('POST', '/products', { name: other, price: 100, quantity: 1 }, auth.token)
      .its('status').should('eq', 201);

    cy.contains('button', 'Nuevo producto').click();
    cy.get('#product-name').type(name);
    cy.get('#product-price').type('2500');
    cy.get('#product-quantity').type('5');
    cy.get('.modal-box').contains('button', 'Crear producto').click();
    cy.contains('Producto creado').should('be.visible');
    cy.contains(name).should('be.visible');

    searchAndExpect(name, other);
    searchAndExpect(other, name);
    searchAndExpect(name, other);

    cy.get(`button[aria-label="Editar ${name}"]`).click();
    cy.get('#product-name').should('have.value', name).clear().type(renamed);
    cy.get('#product-price').clear().type('3000');
    cy.get('.modal-box').contains('button', 'Guardar cambios').click();
    cy.contains('Producto actualizado').should('be.visible');
    cy.contains(renamed).should('be.visible');
    cy.contains('3.000,00').should('be.visible');
    cy.apiRequest('GET', `/products?search=${encodeURIComponent(renamed)}`, undefined, auth.token).then((resp) => {
      const saved = resp.body.data.find((p: any) => p.name === renamed);
      expect(saved, 'producto editado guardado con el nombre nuevo').to.exist;
      expect(Number(saved.price), 'precio editado').to.eq(3000);
      expect(Number(saved.quantity), 'stock sin tocar').to.eq(5);
    });

    cy.get(`button[aria-label="Eliminar ${renamed}"]`).click();
    cy.confirmDialog('Eliminar');
    cy.contains(renamed).should('not.exist');
  });

  after(() => {
    cy.apiRequest('GET', `/products?search=${encodeURIComponent('Producto CRUD')}`, undefined, auth.token).then((resp) => {
      resp.body.data.forEach((p: any) => cy.apiRequest('DELETE', `/products/${p.id}`, undefined, auth.token));
    });
    cy.apiRequest('GET', `/products?search=${encodeURIComponent('Producto Invalido')}`, undefined, auth.token).then((resp) => {
      resp.body.data.forEach((p: any) => cy.apiRequest('DELETE', `/products/${p.id}`, undefined, auth.token));
    });
  });
});
