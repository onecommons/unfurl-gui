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
      cy.contains('[data-testid="query-preset"]', 'AWS environment').click()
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
