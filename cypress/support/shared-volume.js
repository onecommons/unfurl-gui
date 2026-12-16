import {dashboardPath} from './dashboard-path'
import slugify from '../../packages/oc-pages/vue_shared/slugify'
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const DRYRUN = Cypress.env('DRYRUN')

/*
 * share-resource-toggle's menu uses positioning-strategy="fixed", which
 * @gitlab/ui mounts on <body>, so its items are outside the card that opened it.
 * Forced: the item can sit under the page footer.
 */
export function clickShareMenuItem(label) {
  cy.get('.gl-new-dropdown-panel:visible').contains('button', label).click({force: true})
}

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


  cy.get(`[data-testid="${cardTestId}"]`).contains("button", "Share").scrollIntoView().click()
  clickShareMenuItem("Share in current environment")
  cy.get(`[data-testid="${cardTestId}"]`).contains("button", "Shared").should('exist')
  cy.wait(BASE_TIMEOUT / 2)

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

  cy.get(`[data-testid="${cardTestId}"]`).contains("button", "Shared").scrollIntoView().click()
  clickShareMenuItem("Stop sharing")
  cy.get(`[data-testid="${cardTestId}"]`).contains("button", "Share").should('exist')

  // An unshare that commits a broken environment passes everything above and
  // fails only the next load of it, so load it again from the server.
  reloadUntilUnshared(dep1)
  cy.assertNoErrors()
}

// The unshare is a queued write: reload until the server's copy has dropped
// the shared instance, keyed `__${environment}__${deployment}__${resource}`
function reloadUntilUnshared(dep, tries = 10) {
  const marker = `__${slugify(dep)}__`
  cy.visit(dashboardPath('/-/environments'))
  cy.withStore().then(store => {
    const environments = store.getters.getEnvironments || []
    const shared = environments.some(env => Object.keys(env.instances || {}).some(name => name.includes(marker)))
    if (!shared) return
    if (tries <= 1) throw new Error(`${dep} is still shared in the reloaded environments`)
    cy.wait(BASE_TIMEOUT / 4)
    reloadUntilUnshared(dep, tries - 1)
  })
}


