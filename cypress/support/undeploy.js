const USERNAME = Cypress.env('OC_IMPERSONATE')
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')
import slugify from '../../packages/oc-pages/vue_shared/slugify'
import {dashboardPath} from './dashboard-path'
function undeploy(deploymentTitle, _options) {
  const {verify, sharedResource, waitForJob} = Object.assign({
    verify: true,
    // without verifying it, still let the teardown job finish: it commits to
    // the dashboard, and a save made meanwhile is refused as a stale write
    waitForJob: false,
    // title of a shared resource the deployment holds: teardown then warns
    // and asks for "Undeploy Anyway" instead of "Confirm"
    sharedResource: null,
  }, _options)

  cy.assertDeploymentRunning(deploymentTitle)
  cy.deploymentRowAction(deploymentTitle, 'Teardown')
  if(sharedResource) {
    cy.contains('.modal-content', "can't be safely torn down yet")
      .should('contain', `An unprotected shared resource ${sharedResource} exists`)
    cy.contains('button', 'Undeploy Anyway').click()
  } else {
    cy.contains('button', 'Confirm').click()
  }
  cy.url({timeout: 20000}).should('include', slugify(deploymentTitle))

  if(!verify && waitForJob) {
    cy.withJob(job => cy.withCompletedJob(job, () => {}))
  }

  if(verify) {
    cy.withJob(job => {
      cy.expectSuccessfulJob(job)
      cy.withCompletedJob(job, () => {
        cy.visit(dashboardPath(`/-/deployments?show=destroyed`))
        cy.contains('td', deploymentTitle).should('exist')
      })
    })
  }
}


Cypress.Commands.add('undeploy', undeploy)
