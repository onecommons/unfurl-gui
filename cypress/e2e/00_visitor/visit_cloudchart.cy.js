const OC_URL = Cypress.env('OC_URL')

describe('Cloudmap', () => {
  before(() => {
    cy.visit('/cloud')
  })

  it('Should have a chart rendered', () => {
    cy.get('#chart svg').should('be.visible')
  })

  describe('Categories', () => {
    function categoryTest(category) {
      it(`has a label for ${category}`, () => {
        // cypress unable to detect visibility here
        cy.contains('text', category).should('to.exist')
      })
    }

    [
      'Database',
      'DNS',
      'Volume',
      'Compute',
      'Key-Value Store',
      'Application',
      'Mail'
    ].forEach(categoryTest)

  })

  describe('Advanced search', () => {
    const POSTGRES = 'PostgresDB@unfurl.cloud/onecommons/std:generic_types'

    it('finds the types an AWS environment can deploy for a type picked from the suggestions', () => {
      cy.get('[data-testid="graph-advanced"]').click()
      cy.get('[data-testid="query-builder"]').should('be.visible')
      cy.get('[data-testid="query-kind"]').select('types')
      cy.get('[data-testid="query-add-condition"]').click()
      cy.get('[data-testid="query-condition"] .gl-form-combobox input').should('have.attr', 'autocomplete', 'off').type('/unfurl.tosca.metadata/deployable')
      cy.get('[data-testid="query-condition"] input.qb-value').type('true')
      // a kind's new path suggestions don't drop the filled rows' menus open
      cy.get('[data-testid="query-kind"]').select('artifacts')
      // (rendered items, not visibility: an open menu below the pane's edge counts as hidden)
      cy.get('[data-testid="combobox-result"]').should('not.exist')
      cy.get('[data-testid="query-kind"]').select('types')
      cy.get('[data-testid="query-type-name"] input').type('postgres')
      cy.contains('[data-testid="combobox-result"]', POSTGRES).click()
      cy.get('[data-testid="query-request"]').should('contain', `/name<:["${POSTGRES}"]`)
      cy.get('[data-testid="query-command"]').should('contain', 'unfurl search')
      cy.get('[data-testid="graph-search-submit"]').click()

      cy.location('hash').should('match', /^#query\?kind=types&filter=/)
      cy.contains('[data-testid="graph-search-hit"]', 'AWS RDS managed PostgresSQL').scrollIntoView().should('be.visible')
      cy.get('[data-testid="graph-search-error"]').should('not.exist')

      // remembered: a later visit lists it under Recent, and it runs again from there
      cy.visit('/cloud')
      cy.get('[data-testid="graph-advanced"]').click()
      // a long one is cut in the middle; its title has it whole
      cy.get('[data-testid="query-recent-item"]').first().should('have.attr', 'title').and('contain', '/name<:')
      cy.get('[data-testid="query-recent-item"]').first().click()
      cy.location('hash').should('match', /^#query\?kind=types&filter=/)
      cy.contains('[data-testid="graph-search-hit"]', 'AWS RDS managed PostgresSQL').should('exist')
    })

    it('completes a field with Tab, and offers the comparisons the field takes', () => {
      cy.visit('/cloud')
      cy.get('[data-testid="graph-advanced"]').click()
      cy.get('[data-testid="query-kind"]').select('types')
      cy.get('[data-testid="query-add-condition"]').click()
      const path = () => cy.get('[data-testid="query-condition"] .qb-path input')

      // an object: completed, and its members listed under it
      path().type('/metad').trigger('keydown', {key: 'Tab'})
      path().should('have.value', '/metadata').and('have.focus')
      cy.get('[data-testid="query-condition"] [data-testid="combobox-result"]').should('contain', '/metadata/title')

      // a plain field: completed, and on to the comparison, which has no type comparisons
      path().type('/titl').trigger('keydown', {key: 'Tab'})
      path().should('have.value', '/metadata/title')
      cy.get('[data-testid="query-condition"] [data-testid="query-op"]').should('have.focus')
        .find('option[value="<:"]').should('not.exist')

      // a typeRef: the type comparisons, and a value that suggests types
      path().clear().type('/dependencies/implementation_requirements')
      cy.get('[data-testid="query-condition"] [data-testid="query-op"]').select(':>')
      cy.get('[data-testid="query-condition"] [data-testid="query-type-value"] input').type('postgres')
      cy.get('[data-testid="query-condition"] [data-testid="combobox-result"]').should('contain', 'PostgresDB@')
    })

    it("opens a link's query in the builder", () => {
      cy.visit(`/cloud#query?kind=types&filter=/name<:["${POSTGRES}"]`)
      cy.get('[data-testid="query-builder"]').should('be.visible')
      cy.get('[data-testid="query-kind"]').should('have.value', 'types')
      cy.get('[data-testid="query-type-name"] input').should('have.value', POSTGRES)
      cy.contains('[data-testid="graph-search-hit"]', 'AWS RDS managed PostgresSQL').scrollIntoView().should('be.visible')
    })
  })


})
