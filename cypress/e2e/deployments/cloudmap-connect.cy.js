const OC_URL = Cypress.env('OC_URL')
const REPOS_NAMESPACE = Cypress.env('REPOS_NAMESPACE')
const AWS_ENVIRONMENT_NAME = Cypress.env('AWS_ENVIRONMENT_NAME')
const USE_UNFURL_DNS = Cypress.env('USE_UNFURL_DNS')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')

// the public deployment testing-shared/fixtures/cloudmap.yaml lists as a service,
// named and titled as cloudmap-services.ts converts it
const SERVICE = 'discourse-public__the_app'
const SERVICE_TITLE = 'Discourse (discourse.example.com)'
const CONNECTED = `__${SERVICE}`

describe('Connect to a service from the cloudmap', () => {
  const env = AWS_ENVIRONMENT_NAME
  const title = `Cy Cloudmap Connect ${Date.now().toString(36)}`
  const projectPath = `${REPOS_NAMESPACE || 'onecommons/blueprints'}/nestedcloud`

  before(() => {
    cy.whenEnvironmentAbsent(env, () => {
      cy.createAWSEnvironment({
        environmentName: env,
        shouldCreateExternalResource: true,
        shouldCreateDNS: !USE_UNFURL_DNS,
      })
    })
  })

  it('connects a requirement to a public deployment and keeps it after a reload', () => {
    cy.visit(`${OC_URL}/${projectPath}/-/overview`)
    // as recreateDeployment does: on Unfurl Cloud the button is covered until the page settles
    cy.get('[data-testid="deploy-template-aws"]')
    cy.wait(BASE_TIMEOUT / 2)
    cy.get('[data-testid="deploy-template-aws"]').click()

    cy.get('[data-testid="deployment-name-input"]').focus()
    cy.get('[data-testid="deployment-name-input"]').invoke('val', '')
    cy.wait(500)
    cy.get('[data-testid="deployment-name-input"]').type(title)
    cy.get('[data-testid="deployment-environment-select"]').click()
    cy.get(`[data-testid="deployment-environment-selection-${env}"]`).click({force: true})
    cy.contains('button', 'Next').click()

    cy.url().should('include', 'deployment-drafts')
    cy.get('[data-testid="card-the_app"]').should('exist')

    // enabled once the cloudmap's services for the requirement have arrived
    cy.get('[data-testid="connect-dependency-the_app.nested"]').should('not.be.disabled').click()
    cy.get(`[data-testid="resource-selection-${SERVICE}"]`).should('contain.text', SERVICE_TITLE).click()
    cy.contains('button', 'Next').click()
    cy.get('[data-testid="delete-or-disconnect-the_app.nested"]').should('exist')

    cy.get('[data-testid="save-draft-btn"]').click()
    // the editor is on the drafts route already; a finished save navigates
    // back to it without `ts`
    cy.url().should('not.include', 'ts=')
    cy.reload()
    cy.get('[data-testid="card-the_app"]').should('exist')

    // read back from the server's export: what the GUI connected before the
    // reload is gone, so these exist only if the server stored the import
    cy.withStore().then(store => {
      const templates = store.state.templateResources.resourceTemplates
      const nested = templates.the_app.dependencies.find(dep => dep.name == 'nested')
      expect(nested.match, 'the_app.nested').to.equal(CONNECTED)
      expect(templates[CONNECTED], CONNECTED).to.exist
      expect(templates[CONNECTED].imported, `${CONNECTED}.imported`).to.equal('discourse-public:the_app')
    })
  })
})
