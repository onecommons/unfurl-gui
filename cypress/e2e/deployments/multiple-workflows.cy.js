import {deploymentFixturePath} from '../../support/deployment-fixture'
import {dashboardPath} from '../../support/dashboard-path'
const FIXTURE = deploymentFixturePath('aws__minecraft__minecraft')
const USERNAME = Cypress.env('OC_IMPERSONATE')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const DRYRUN = Cypress.env('DRYRUN')

function deploymentName(baseTitle) {
  return `Cy ${baseTitle} ${Date.now().toString(36).slice(4) + Math.random().toString().slice(-4)}`
}


// Standalone's deploy button runs nothing: as recreateDeployment does, the
// spec runs the dry run itself -- here both at once, after both are saved.
const standaloneDeploys = []

function deployDraft(draft) {
    cy.contains('a', 'Your Deployments').click()
    cy.contains('tr', draft).within(() => {
      cy.contains('Edit Draft').click()
    })
    cy.wait(BASE_TIMEOUT / 2)
    cy.whenGitlab(() => {
      if(DRYRUN) {
        // as recreateDeployment does: the deploy button alone runs it for real
        cy.get('[data-testid="deploy-options"] [data-testid="base-dropdown-toggle"]').click()
        cy.get('[data-testid="toggle-dry-run"]').check({force: true})
      }
    })
    // forced: the dry-run popover can cover the button
    cy.get('[data-testid="deploy-button"]:not([disabled])').click({force: true})
    // A deploy saves the draft, then creates the pipeline, then leaves the
    // draft page. Going back after a fixed wait abandoned the first deploy
    // partway, so only the second ever got a pipeline.
    cy.url({timeout: BASE_TIMEOUT * 10}).should('not.include', 'deployment-drafts')
    cy.whenUnfurlGUI(() => {
      cy.withStore(store => {
        const deployment = store.getters.getDeployment
        const dir = store.getters.lookupDeployPath(deployment.name, deployment._environment)?.name
        expect(dir, `deploy path of ${draft}`).to.exist
        standaloneDeploys.push({name: deployment.name, environment: deployment._environment, dir})
      })
    })
    cy.go('back')
}

function runStandaloneDeploys() {
  cy.whenUnfurlGUI(() => {
    cy.then(() => {
      const runs = standaloneDeploys.map(({name, environment, dir}) =>
        `RUN_UNFURL_LOG_NAME=${Cypress.spec.name}-${name} ./testing-shared/run-unfurl.sh deploy --dryrun --use-environment ${environment} --approve --jobexitcode error ${dir} &`)
      cy.execLoud(`${runs.join(' ')} wait`, {timeout: BASE_TIMEOUT * 100, failOnNonZeroExit: false})
    })
  })
}

describe('Multiple workflows', () => {
  it('Can run multiple deployments simultaneously', () => {
    const baseTitle = 'Simultaneous deployments'
    let dep1 = deploymentName(baseTitle), dep2 = deploymentName(baseTitle)
    cy.recreateDeployment({
      fixture: FIXTURE,
      shouldSave: true,
      title: dep1
    })

    cy.recreateDeployment({
      fixture: FIXTURE,
      shouldSave: true,
      title: dep2
    })

    cy.contains('Cancel Deployment').click()

    deployDraft(dep1)
    deployDraft(dep2)
    runStandaloneDeploys()


    cy.waitUntil(() => {
      cy.visit(dashboardPath('/-/deployments?show=running'))
      cy.get('.oc-table').first().should('exist')
      return cy.document().then($document => {
        let table = $document.querySelector('.oc-table')
        return table.textContent.includes(dep1) && table.textContent.includes(dep2)
      })
    }, {timeout: BASE_TIMEOUT * 30, interval: BASE_TIMEOUT * 3})

    // teardown has no dry run: under DRYRUN its job would run for real; and
    // standalone has no teardown job for the button to start
    cy.whenGitlab(() => cy.undeploy(dep1, {verify: !DRYRUN}))
  })
})
