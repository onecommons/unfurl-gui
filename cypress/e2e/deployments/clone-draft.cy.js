import {deploymentFixturePath} from '../../support/deployment-fixture'
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const DRYRUN = Cypress.env('DRYRUN')
const fixture = deploymentFixturePath('az__nextcloud__sh')

function deploymentName(baseTitle) {
  return `Cy ${baseTitle} ${Date.now().toString(36).slice(4) + Math.random().toString().slice(-4)}`
}

function shouldDeploy(deploymentTemplateTitle) {
  // copied from should deploy with alterations
  cy.whenGitlab(() => {
    if(DRYRUN) {
      // as recreateDeployment does: the deploy button alone runs it for real
      cy.get('[data-testid="deploy-options"] [data-testid="base-dropdown-toggle"]').click()
      cy.get('[data-testid="toggle-dry-run"]').check({force: true})
    }
  })
  // forced, as in recreateDeployment: the dry-run popover can cover the button
  cy.get('[data-testid="deploy-button"]:not([disabled])').click({force: true})
  cy.whenUnfurlGUI(() => {
    cy.url({timeout: BASE_TIMEOUT * 10}).should('not.include', 'deployment-drafts')
    cy.wait(BASE_TIMEOUT)
    // TODO figure out how to chain this?
    cy.withStore((store) => {
      expect(store.getters.getDeployment.status).to.equal(1)
    })

  })
  cy.whenGitlab(() => {
    // cy.url({timeout: BASE_TIMEOUT * 10}).should('include', deploymentTemplateTitle)
    cy.wait(BASE_TIMEOUT)
    cy.withJob((job) => {
      cy.expectSuccessfulJob(job)
    })
    cy.assertDeploymentRunning(deploymentTemplateTitle)

    // TODO make this info available
    // cy.verifyDeployment({deployment, env, dnsZone, sub: subdomain, expectExisting, verificationRoutine}, options.verificationArgs || {})

    // teardown has no dry run: under DRYRUN its job would run for real
    // waited for even unverified: the next test edits this dashboard, and a
    // save made while the teardown job commits to it is refused
    cy.undeploy(deploymentTemplateTitle, {verify: !DRYRUN, waitForJob: true})
  })
}

function editAndDeploy(title) {
  cy.visit(`/${DASHBOARD_DEST}/-/deployments?show=drafts`)

  cy.contains('tr', title).should('exist')

  cy.contains('tr', title).within(() => {
    cy.contains('a', 'Edit Draft').click()
  })

  shouldDeploy(title)
}

function cloneDeployment(ogTitle, cloneTitle) {
  // every deployment, not just drafts: the second test clones a deployed one
  cy.visit(`/${DASHBOARD_DEST}/-/deployments`)

  cy.deploymentRowAction(ogTitle, 'Clone Deployment')

  cy.get('.modal-body input').clear().type(cloneTitle)
  cy.contains('button', 'Confirm').click()

  cy.url().should('contain', `/${DASHBOARD_DEST}/-/deployments/`)
}

describe('Cloning and deploying drafts', () => {
  it('Can clone and deploy drafts for nextcloud', () => {

    const ogTitle = deploymentName('Clone test original')
    const cloneTitle = deploymentName('Clone test')

    cy.recreateDeployment({
      title: ogTitle,
      fixture,
      shouldSave: true
    })

    cloneDeployment(ogTitle, cloneTitle)

    editAndDeploy(cloneTitle)
  })

  it('Can deploy and then clone', () => {

    const ogTitle = deploymentName('Clone test original')
    const cloneTitle = deploymentName('Clone test')

    cy.recreateDeployment({
      title: ogTitle,
      fixture,
      verificationRoutine: 'skip'
    })

    cloneDeployment(ogTitle, cloneTitle)

    editAndDeploy(cloneTitle)
  })

})
