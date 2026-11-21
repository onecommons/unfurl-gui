import {deploymentFixturePath} from '../../support/deployment-fixture'
import slugify from '../../../packages/oc-pages/vue_shared/slugify'
const FIXTURE = deploymentFixturePath('gcp__memos__memos')
const USERNAME = Cypress.env('OC_IMPERSONATE')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const GCP_DNS_ZONE = Cypress.env('GCP_DNS_ZONE')
const INTEGRATION_TEST_ARGS = Cypress.env('INTEGRATION_TEST_ARGS')
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')
const DRYRUN = Cypress.env('DRYRUN')
const OC_URL = Cypress.env('OC_URL')
const GENERATED_PASSWORD = Cypress.env('GENERATED_PASSWORD')
// With admin credentials each user is impersonated; without them (Unfurl
// Cloud, whose dashboards only signing up creates) each signs up with the
// run's password and logs in as themself.
const ADMIN = Cypress.env('OC_USERNAME') && Cypress.env('OC_PASSWORD')

function loginAs(username) {
  if(ADMIN) cy.login(Cypress.env('OC_USERNAME'), Cypress.env('OC_PASSWORD'), username)
  else cy.login(username, GENERATED_PASSWORD)
  // signing in loads no page, and the support hooks take the csrf token and
  // gon.home_project from the one that is loaded
  cy.visit(`${OC_URL}/${username}/dashboard`)
}

// the dashboard's owner adds the member when there is no admin to
function addMember(username, owner) {
  const asOwner = ADMIN? '': ` --login-username ${owner} --login-password ${GENERATED_PASSWORD}`
  cy.execLoud(`./scripts/src/add-project-member.js --username ${username} --project ${owner}/dashboard --accessLevel 30${asOwner}`)
}

describe('Shared dashboard test', () => {
  const baseTitle = 'shared-dashboard-env'
  const baseDeploymentTitle = 'Shared dashboard deployment'
  const suffix = Date.now().toString(36).slice(4) + Math.random().toString().slice(-4)
  const environmentName = `${baseTitle}-gcp${suffix}`.toLowerCase()
  const deploymentTitle = `${baseDeploymentTitle} ${suffix}`

  afterEach(() => {
    // local storage caching allows this test to pass when it shouldn't
    cy.clearLocalStorage()
    // flash messages that don't make sense
    // cy.clearAllSessionStorage() // doesn't work


    cy.window().then(win => {
      win.sessionStorage.clear()
    })

  })

  it('Can create an environment with the owner', () => {
    cy.createGCPEnvironment({
      environmentName,
      shouldCreateExternalResource: true,
      shouldCreateDNS: true
    })
  })

  it('Can create a draft from another user', () => {
    const usernameA = `shared-dashboard-user-${suffix}A`
    const usernameB = `shared-dashboard-user-${suffix}B`
    const password = ADMIN? '': ` --password ${GENERATED_PASSWORD}`
    const dashboard = INTEGRATION_TEST_ARGS.dashboardRepo? ` --dashboard ${INTEGRATION_TEST_ARGS.dashboardRepo}`: ''
    cy.execLoud(`yarn create-user --username ${usernameA}${password}${dashboard}`)
    cy.execLoud(`yarn create-user --username ${usernameB}${password}${dashboard}`)
    addMember(usernameB, USERNAME)
    addMember(usernameB, usernameA)

    // usernameB is now a member of multiple other users' dashboards

    cy.logout()
    loginAs(usernameB)
    cy.recreateDeployment({
      fixture: FIXTURE,
      env: environmentName,
      title: deploymentTitle,
      shouldSave: true,
    })

    // back to the owner, whose dashboard the hooks before the next test write to
    cy.logout()
    loginAs(USERNAME)
  })

  it('Can deploy the draft', () => {
    cy.visit(`${OC_URL}/${USERNAME}/dashboard/-/merge_requests`)
    cy.contains('a', '[Draft]').click()
    cy.get('[data-testid="mark-as-ready-button"]').click()
    cy.wait(BASE_TIMEOUT / 2)
    cy.get('[data-testid="merge-button"]').click()
    // the widget polls, and can take a while to report the merge
    cy.contains('[data-testid="mr-widget-content"]', 'Merged', {timeout: BASE_TIMEOUT * 4}).should('exist')
    cy.wait(BASE_TIMEOUT) // this is stupidly slow for some reason
    cy.get('[data-testid="description-content"]').within(() => {
      cy.contains('a', slugify(deploymentTitle)).click()
    })
    cy.wait(BASE_TIMEOUT / 2)
    // the merged deployment is exported cold
    cy.get('[data-testid="deploy-button"]', {timeout: BASE_TIMEOUT * 4}).should('not.be.disabled')
    if(DRYRUN) {
      // as recreateDeployment does
      cy.get('[data-testid="deploy-options"] [data-testid="base-dropdown-toggle"]').click()
      cy.get('[data-testid="toggle-dry-run"]').check({force: true})
      // closed first: a click while it is open only closes it
      cy.get('body').type('{esc}')
    }
    cy.get('[data-testid="deploy-button"]:not([disabled])').click()
    // what deploy() does before anything else, so a lost click fails here
    cy.contains('Starting deployment').should('exist')
    cy.wait(BASE_TIMEOUT / 2)

    cy.contains('a', 'Console').should('exist')

    cy.withJob((job) => {
      cy.expectSuccessfulJob(job)
    })

    cy.undeploy(deploymentTitle, {verify: false})
  })

})

