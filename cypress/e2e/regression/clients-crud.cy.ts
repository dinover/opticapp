import { uniqueName } from '../../support/testData';
import type { AuthPayload } from '../../support/commands';

describe('Regression · Clientes (CRUD y validaciones)', () => {
  let auth: AuthPayload;

  before(() => {
    cy.apiLogin(Cypress.env('qaUsername'), Cypress.env('qaPassword')).then((a) => (auth = a));
  });

  beforeEach(() => {
    cy.visitAsUser('/clients', auth);
  });

  it('el nombre es obligatorio para crear un cliente', () => {
    cy.contains('button', 'Nuevo cliente').click();
    cy.get('.modal-box').contains('button', 'Crear cliente').click();
    // El form no llega a mandarse: el input required de HTML bloquea el submit.
    cy.get('#client-name:invalid').should('exist');
  });

  /**
   * Busca `term` y verifica que aparece la fila de ese cliente y NO la de
   * `excluded`. Espera la respuesta de la búsqueda y que la tabla ya muestre
   * el resultado: mientras carga, la tabla muestra filas skeleton sin botones
   * y cualquier `not.exist` pasaría aunque el filtro no funcionara.
   *
   * Se mira por el botón de cada fila con `exist` y no `be.visible`: en
   * pantallas angostas la tabla scrollea en horizontal y la columna de
   * acciones queda fuera de vista aunque la fila esté.
   */
  function searchAndExpect(term: string, excluded: string) {
    // Solo el request con este término exacto: la página puede pedir más de
    // una vez por búsqueda, y un request viejo no prueba nada.
    cy.intercept({ method: 'GET', pathname: '/api/clients', query: { search: term } }).as('search');
    cy.get('input[aria-label="Buscar clientes"]').clear().type(term);
    cy.wait('@search');
    cy.get(`button[aria-label="Editar ${term}"]`).should('exist');
    cy.get(`button[aria-label="Editar ${excluded}"]`).should('not.exist');
  }

  it('crea, edita, busca y elimina un cliente de punta a punta', () => {
    const name = uniqueName('Cliente CRUD');
    const renamed = `${name} (editado)`;
    // Un segundo cliente que la búsqueda tiene que dejar afuera: sin él, el
    // paso de búsqueda pasaría aunque el filtro no hiciera nada.
    const other = uniqueName('Cliente CRUD Otro');
    cy.apiRequest('POST', '/clients', { name: other }, auth.token).its('status').should('eq', 201);

    cy.contains('button', 'Nuevo cliente').click();
    cy.get('#client-name').type(name);
    cy.get('#client-document').type('99887766');
    cy.get('#client-phone').type('+598 99 000 111');
    cy.get('.modal-box').contains('button', 'Crear cliente').click();
    cy.contains('Cliente creado').should('be.visible');
    cy.contains(name).should('be.visible');

    // Búsqueda: muestra este cliente y deja afuera al otro, y viceversa.
    searchAndExpect(name, other);
    searchAndExpect(other, name);
    searchAndExpect(name, other);

    // Edición.
    cy.get(`button[aria-label="Editar ${name}"]`).click();
    cy.get('#client-name').should('have.value', name).clear().type(renamed);
    cy.get('.modal-box').contains('button', 'Guardar cambios').click();
    cy.contains('Cliente actualizado').should('be.visible');
    cy.contains(renamed).should('be.visible');
    cy.apiRequest('GET', `/clients?search=${encodeURIComponent(renamed)}`, undefined, auth.token).then((resp) => {
      const saved = resp.body.data.find((c: any) => c.name === renamed);
      expect(saved, 'cliente editado guardado con el nombre nuevo').to.exist;
      expect(saved.document_id, 'documento guardado al crear').to.eq('99887766');
    });

    // Eliminación con confirmación.
    cy.get(`button[aria-label="Eliminar ${renamed}"]`).click();
    cy.confirmDialog('Eliminar');
    cy.contains('Cliente eliminado').should('be.visible');
    cy.contains(renamed).should('not.exist');
    cy.apiRequest('GET', `/clients?search=${encodeURIComponent(renamed)}`, undefined, auth.token).then((resp) => {
      expect(resp.body.data.filter((c: any) => c.name === renamed), 'cliente borrado en la API').to.be.empty;
    });
  });

  after(() => {
    // Red de seguridad por si algún assert de UI falla a mitad del test y el
    // cliente de prueba queda sin borrar.
    cy.apiRequest('GET', `/clients?search=${encodeURIComponent('Cliente CRUD')}`, undefined, auth.token).then((resp) => {
      resp.body.data.forEach((c: any) => cy.apiRequest('DELETE', `/clients/${c.id}`, undefined, auth.token));
    });
  });
});
