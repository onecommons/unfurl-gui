import {deploymentFixturePath} from '../../support/deployment-fixture'
const REPOS_NAMESPACE = Cypress.env('REPOS_NAMESPACE')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const DRYRUN = Cypress.env('DRYRUN')
const FIXTURE = deploymentFixturePath('gcp__nextcloud__volume')

// The blueprint recreateDeployment deploys from: the fixture's project, moved
// into REPOS_NAMESPACE the same way run-recreate-deployment.js does.
function blueprintPath(fixture) {
  const projectPath = Object.values(fixture.DeploymentTemplate)[0].projectPath
  return REPOS_NAMESPACE ? `${REPOS_NAMESPACE}/${projectPath.split('/').pop()}` : projectPath
}

function blueprintDeploymentCount(fullPath) {
  return cy.document().then(doc => cy.request({
    method: 'POST',
    url: '/api/graphql',
    headers: {'X-CSRF-Token': doc.querySelector('meta[name="csrf-token"]')?.content},
    body: {
      query: 'query($path: ID!) { project(fullPath: $path) { blueprintDeploymentCount } }',
      variables: {path: fullPath},
    },
  })).its('body.data.project.blueprintDeploymentCount')
}

// Unfurl Cloud records a blueprint's deployments as their pipelines succeed
// (Ci::RecordBlueprintDeploymentWorker); standalone has no such record.
describe('Blueprint deployment count', () => {
  it('counts a successful deployment of the blueprint', () => {
    cy.whenUnfurlGUI(() => cy.log('standalone records no blueprint deployments'))
    // the deployment is never torn down, so a real run would leave a VM and
    // disk running
    if(!DRYRUN) {
      cy.log('skipped: dry runs only')
      return
    }
    cy.whenGitlab(() => {
      cy.fixture(FIXTURE).then(fixture => {
        const path = blueprintPath(fixture)
        cy.visit('/')
        blueprintDeploymentCount(path).then(before => {
          cy.recreateDeployment({fixture: FIXTURE, skipTeardown: true})

          // the worker runs after the pipeline finishes, so poll for it
          cy.visit('/')
          cy.waitUntil(
            () => blueprintDeploymentCount(path).then(count => count == before + 1),
            {timeout: BASE_TIMEOUT * 6, interval: 2000, errorMsg: `${path}'s deployment count stayed at ${before}`}
          )
        })
      })
    })
  })
})
