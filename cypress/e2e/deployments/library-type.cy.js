const OC_URL = Cypress.env('OC_URL')
const REPOS_NAMESPACE = Cypress.env('REPOS_NAMESPACE')
const AWS_ENVIRONMENT_NAME = Cypress.env('AWS_ENVIRONMENT_NAME')
const USE_UNFURL_DNS = Cypress.env('USE_UNFURL_DNS')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')

describe("Create a requirement from a type library's type the deployment doesn't import", () => {
  const env = AWS_ENVIRONMENT_NAME
  const title = `Cy Library Type ${Date.now().toString(36)}`
  const projectPath = `${REPOS_NAMESPACE || 'onecommons/blueprints'}/baserow`

  before(() => {
    cy.whenEnvironmentAbsent(env, () => {
      cy.createAWSEnvironment({
        environmentName: env,
        shouldCreateExternalResource: true,
        shouldCreateDNS: !USE_UNFURL_DNS,
      })
    })
  })

  // the draft's container host needs a std Compute. This one is defined by a
  // type library no test blueprint imports (testing-shared/fixtures/cloudmap.yaml
  // records it), so it's offered from the cloudmap, as a placeholder
  const LIBRARY = 'https://unfurl.cloud/onecommons/testing/type_library_fixture.git'
  const TYPE = 'TestCompute@unfurl.cloud/onecommons/testing/type_library_fixture'
  const HOST = 'host-for-container_service'
  const TITLE = 'Library VM'
  const CREATED = 'library-vm'

  it('picks one, imports it from its module and keeps it after a reload', () => {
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

    // offered before it's picked, as a placeholder: no inputs, its library to fetch
    cy.withStore().should(store => {
      const host = store.state.templateResources.resourceTemplates[HOST]
      expect(host, HOST).to.exist
      const dep = host.dependencies.find(d => d.name == 'host')
      const offered = store.getters.availableResourceTypesForRequirement(dep).find(t => t.name == TYPE)
      expect(offered, `${TYPE} offered`).to.exist
      expect(offered._sourceinfo).to.include({incomplete: true, file: 'service_template.yaml', url: LIBRARY})
    })

    cy.get('[data-testid^=tab-requirements-]').each(el => el.click())
    cy.get(`[data-testid="create-dependency-${HOST}.host"]`).click()
    // the list names a type by its local name
    cy.get(`[data-testid="resource-selection-${TYPE.split('@')[0]}"]`).click()
    cy.setResourceTemplateTitle(TITLE)
    cy.contains('button', 'Next').click()
    cy.get(`[data-testid="card-${CREATED}"]`).should('exist')

    // the type the library's own export gives, imported from the file that defines it
    cy.withStore().then(store => {
      const created = store.state.templateResources.resourceTemplates[CREATED]
      expect(created.type, 'type').to.equal(TYPE)
      expect(created._sourceinfo, '_sourceinfo').to.deep.equal({file: 'service_template.yaml', url: LIBRARY})
      expect(store.getters.resolveResourceTypeFromAny(TYPE)._sourceinfo.incomplete, 'resolved incomplete').to.be.undefined
    })

    cy.get('[data-testid="save-draft-btn"]').click()
    cy.url().should('not.include', 'ts=')
    cy.reload()
    cy.get('[data-testid="card-the_app"]').should('exist')

    // read back from the server's export: the type resolves only if the draft imports it
    cy.withStore().should(store => {
      const templates = store.state.templateResources.resourceTemplates
      expect(templates[HOST].dependencies.find(d => d.name == 'host').match, `${HOST}.host`).to.equal(CREATED)
      expect(templates[CREATED], CREATED).to.exist
      expect(templates[CREATED].type, `${CREATED}.type`).to.equal(TYPE)
      const type = store.getters.resolveResourceTypeFromAny(TYPE)
      expect(type, TYPE).to.exist
      expect(type._sourceinfo?.incomplete, `${TYPE} incomplete`).to.be.undefined
    })
    cy.assertNoErrors()
  })
})
