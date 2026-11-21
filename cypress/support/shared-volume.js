import {dashboardPath} from './dashboard-path'
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const DRYRUN = Cypress.env('DRYRUN')

export function deploymentNames(...titles) {
  const descriminator =  Date.now().toString(36).slice(4) + Math.random().toString(36).slice(4)
  return titles.map(baseTitle => `Cy ${baseTitle} ${descriminator}`)
}


export function deploySharedVolume1(dep, fixture, cardTestId) {
  const subdomain = dep.split(' ').pop()
  cy.recreateDeployment({
    fixture,
    title: dep,
    skipTeardown: true,
    subdomain
  })

  cy.visit(dashboardPath(`/-/deployments?show=running`))

  cy.contains("a", dep).click()


  cy.get(`[data-testid="${cardTestId}"]`).within(() => {
    cy.contains("button", "Share").scrollIntoView().click()
    cy.contains("button", "Share in current environment").click({force: true})
    cy.contains("button", "Shared").should('exist')
    cy.wait(BASE_TIMEOUT / 2)
  })

  // teardown has no dry run: under DRYRUN its job would run for real
  cy.undeploy(dep, {verify: !DRYRUN})
}

export function deploySharedVolume2(dep1, dep2, fixture, cardTestId) {
  const subdomain = dep2.split(' ').pop()
  cy.recreateDeployment({
    fixture,
    title: dep2,
    expectExisting: true,
    subdomain
  })

  cy.visit(dashboardPath(`/-/deployments`))

  cy.contains("a", dep1).click()

  cy.get(`[data-testid="${cardTestId}"]`).within(() => {
    cy.contains("button", "Shared").scrollIntoView().click()
    // the dropdown item can sit under the page footer, like the Share one above
    cy.contains("button", "Stop sharing").click({force: true})
    cy.contains("button", "Share").should('exist')
  })

}


