import {deploymentFixturePath} from '../../support/deployment-fixture'
import {dashboardPath} from '../../support/dashboard-path'
import {clickShareMenuItem} from '../../support/shared-volume'
const FIXTURE = deploymentFixturePath('gcp__nextcloud__fullsh')
const USERNAME = Cypress.env('OC_IMPERSONATE')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const DRYRUN = Cypress.env('DRYRUN')

function deploymentName(baseTitle) {
  return `Cy ${baseTitle} ${Date.now().toString(36).slice(4) + Math.random().toString().slice(-4)}`
}


function deployDraft(draft) {
    cy.contains('a', 'Your Deployments').click()
    cy.contains('tr', draft).within(() => {
      cy.contains('Edit Draft').click()
    })
    cy.wait(BASE_TIMEOUT / 2)
    cy.get('[data-testid="deploy-button"]').click()
    cy.wait(BASE_TIMEOUT / 2)
    cy.go('back')
}

describe('Shared redis', () => {
  it('Can deploy with shared redis instance', () => {
    let dep1 = deploymentName('Sharing'), dep2 = deploymentName('Borrowing')
    cy.recreateDeployment({
      fixture: FIXTURE,
      title: dep1,
      skipTeardown: true
    })

    cy.visit(dashboardPath(`/-/deployments?show=running`))

    cy.contains("a", dep1).click()


    cy.get('[data-testid="card-self-hosted-redis"]').contains("button", "Share").click()
    clickShareMenuItem("Share in current environment")

    cy.recreateDeployment({
      fixture: FIXTURE,
      title: dep2
    })

    // teardown has no dry run: under DRYRUN its job would run for real
    cy.undeploy(dep1, {sharedResource: 'Self-hosted Redis', verify: !DRYRUN})
  })
})
