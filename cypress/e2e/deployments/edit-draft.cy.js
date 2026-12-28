import {deploymentFixturePath} from '../../support/deployment-fixture'
import {dashboardPath} from '../../support/dashboard-path'

const fixture = deploymentFixturePath('aws__minecraft__minecraft')
const REPOS_NAMESPACE = Cypress.env('REPOS_NAMESPACE')
const AWS_ENVIRONMENT_NAME = Cypress.env('AWS_ENVIRONMENT_NAME')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const suffix = Date.now().toString(36)
const first = `Cy edit first ${suffix}`
const second = `Cy edit second ${suffix}`
const DISK_SIZE = '[data-testid="oc-input-ec2-instance-disk_size"]'

const slugOf = title => title.toLowerCase().replaceAll(' ', '-')

function visitDrafts() {
  cy.visit(dashboardPath('/-/deployments?show=drafts'))
  cy.window().then(win => { win.samePage = true })
}

function editDraft(title) {
  cy.contains('tr', title).contains('a', 'Edit Draft').click()
  cy.location('pathname').should('match', new RegExp(`/deployment-drafts/.*/${slugOf(title)}$`))
  cy.contains('.oc_card_title', title).should('exist')
  // a page load would have dropped it
  cy.window().should('have.property', 'samePage', true)
}

function expectDrafts() {
  cy.location('pathname').should('equal', dashboardPath('/-/deployments'))
  cy.contains('tr', first).should('exist')
  cy.contains('tr', second).should('exist')
  cy.window().should('have.property', 'samePage', true)
}

// what a save writes, and where
function editorState() {
  return cy.withStore().then(({state, getters}) => {
    const {path, projectPath, environmentScope, commitBranch, deploymentParams} = state.deployment_template_updates
    return JSON.parse(JSON.stringify({
      path, projectPath, environmentScope, commitBranch, deploymentParams,
      blueprint: state.project.globalVars.projectPath,
      template: getters.getDeploymentTemplate,
      cards: getters.getCardsStacked.map(({name, type, properties, dependencies}) => ({name, type, properties, dependencies})),
    }))
  })
}

function setDiskSize(value) {
  cy.getInputOrTextarea(DISK_SIZE).clear().type(value)
  cy.getInputOrTextarea(DISK_SIZE).blur()
  cy.wait(500) // edits are staged after a debounce
}

describe('Editing a draft from the dashboard', () => {
  it('opens and leaves the editor without loading a page, and saves only that draft', () => {
    cy.recreateDeployment({fixture, shouldSave: true, title: first})
    cy.recreateDeployment({fixture, shouldSave: true, title: second})

    const confirmed = cy.stub().returns(true)
    cy.on('window:confirm', confirmed)

    visitDrafts()
    editDraft(first)
    cy.contains('Cancel Deployment').click()
    expectDrafts()

    editDraft(first)
    setDiskSize('41')
    cy.go('back')
    expectDrafts()
    cy.then(() => expect(confirmed.callCount, 'warnings about unsaved changes').to.equal(1))
    cy.withStore().then(({state}) => {
      const {path, projectPath, preparedMutations} = state.deployment_template_updates
      expect({path, projectPath, preparedMutations}).to.deep.equal({path: undefined, projectPath: undefined, preparedMutations: []})
    })

    editDraft(second)
    cy.wait(1000) // the form stages its starting values a moment after it appears
    editorState().then(inPlace => {
      cy.reload()
      cy.contains('.oc_card_title', second).should('exist')
      cy.wait(1000)
      editorState().should('deep.equal', inPlace)
    })

    visitDrafts()
    editDraft(second)
    setDiskSize('42')
    cy.contains('button', 'Save as Draft').click()
    cy.contains('Draft saved!').should('exist')
    cy.window().should('not.have.property', 'samePage')

    visitDrafts()
    editDraft(second)
    cy.getInputOrTextarea(DISK_SIZE).should('have.value', '42')
    cy.contains('Cancel Deployment').click()
    editDraft(first)
    cy.getInputOrTextarea(DISK_SIZE).should('have.value', '32')
  })
  it("doesn't recreate a draft deleted while its editor was open", () => {
    cy.on('window:confirm', () => { throw new Error('asked about unsaved changes') })
    cy.intercept('POST', '**/create_ensemble*').as('create')
    visitDrafts()
    editDraft(first)
    setDiskSize('43')
    // what the dashboard's own refresh does once another tab has deleted it
    cy.withStore().then(store => {
      const paths = store.getters.allDeploymentPaths
      const left = paths.filter(({name}) => !name.endsWith(`/${slugOf(first)}`))
      expect(left).to.have.length(paths.length - 1)
      store.commit('setDeploymentPaths', left.map(path => ({...path})))
    })
    cy.contains('button', 'Save as Draft').click()
    cy.location('pathname').should('equal', dashboardPath('/-/deployments'))
    cy.contains(`${slugOf(first)} was deleted after you opened it`).should('be.visible')
    cy.get('@create.all').should('have.length', 0)
  })
  it('opens the editor from the dashboard dialog and from a deployment page', () => {
    const third = `Cy edit third ${suffix}`
    cy.on('window:confirm', () => true)

    // Unfurl Cloud starts a deployment from the blueprint's page instead
    cy.whenUnfurlGUI(() => {
      cy.visit(dashboardPath(`/?blueprintProject=${REPOS_NAMESPACE}/minecraft#new-deployment`))
      // until then, Next loads the editor's page
      cy.waitUntil(() => cy.window().then(({$store}) => (
        Boolean($store?.getters.isDashboardLoaded) && !$store.getters.deploymentsProgress
      )), {timeout: BASE_TIMEOUT * 2, interval: 500, errorMsg: 'the deployments did not finish loading'})
      cy.window().then(win => { win.samePage = true })
      cy.contains('button', 'Select a Deployment Blueprint').click()
      cy.get('.modal-body .dropdown-item').contains(/aws|amazon/i).click()
      cy.get('[data-testid="deployment-name-input"]').clear().type(third)
      cy.get('[data-testid="deployment-environment-select"]').click()
      cy.get(`[data-testid="deployment-environment-selection-${AWS_ENVIRONMENT_NAME}"]`).click({force: true})
      cy.contains('button', 'Next').click()

      cy.location('pathname').should('match', new RegExp(`/deployment-drafts/.*/${slugOf(third)}$`))
      cy.contains('.oc_card_title', third).should('exist')
      cy.window().should('have.property', 'samePage', true)
      cy.get('body').should('not.have.class', 'modal-open')
      cy.get('.modal-backdrop').should('not.exist')
      // it has no host until one is created
      cy.get('[data-testid^="create-dependency-"]').should('exist')
      cy.contains('button', 'Save as Draft').click()
      cy.contains('Draft saved!').should('exist')
      visitDrafts()
      editDraft(third)
      cy.get('[data-testid^="create-dependency-"]').should('exist')
    })

    // saved by the test above
    const deploymentPage = dashboardPath(`/-/deployments/${AWS_ENVIRONMENT_NAME}/${slugOf(second)}`)
    cy.visit(deploymentPage)
    cy.window().then(win => { win.samePage = true })
    cy.get('[data-testid="dashboard-deployment-page"] [data-testid="card-ec2-instance"]').should('exist')
    editDraft(second)
    cy.getInputOrTextarea(DISK_SIZE).should('have.value', '42')
    cy.contains('Cancel Deployment').click()
    cy.location('pathname').should('equal', deploymentPage)
    cy.get('[data-testid="dashboard-deployment-page"] [data-testid="card-ec2-instance"]').should('exist')
    cy.window().should('have.property', 'samePage', true)

    cy.whenGitlab(() => {
      const link = page => cy.get(`#super-sidebar-non-static-section a[href$="${dashboardPath(`/-/${page}`)}"]`)
      visitDrafts()
      editDraft(second)
      link('deployments').should('have.class', 'selected')
      link('environments').click({force: true})
      cy.location('pathname').should('equal', dashboardPath('/-/environments'))
      link('environments').should('have.class', 'selected')
      link('deployments').should('not.have.class', 'selected')
      cy.contains(AWS_ENVIRONMENT_NAME).should('exist')
      cy.window().should('have.property', 'samePage', true)
    })
  })
})
