import {ALERT_BODY} from '../../support/alerts'
import {dashboardPath} from '../../support/dashboard-path'
const GCP_ENVIRONMENT_NAME = Cypress.env('GCP_ENVIRONMENT_NAME')
const REPOS_NAMESPACE = Cypress.env('REPOS_NAMESPACE')
const SMORGASBORD_PROJECT = Cypress.env('SMORGASBORD_PROJECT') || 'onecommons/testing/smorgasbord'
const STANDALONE_UNFURL = Cypress.env('STANDALONE_UNFURL')

// only for subsequent tests with the environment we create
const USE_UNFURL_DNS = Cypress.env('USE_UNFURL_DNS')

function propertySort(a, b) {
  return a.name.localeCompare(b.name)
}

describe('Smorgasbord blueprint test', () => {
  const suffix = Date.now().toString(36).slice(4) + Math.random().toString().slice(-4)
  const deploymentTitle = `Smorgasbord ${suffix}`
  const env = GCP_ENVIRONMENT_NAME

  // Not derived from REPOS_NAMESPACE: smorgasbord lives in the testing
  // namespace (it is not a production blueprint), while the run's namespace is
  // where the deployable blueprints live.
  // The fork serves the blueprint overview from its own route,
  // `oc/config/routes/project.rb`'s `scope '-' { get 'overview(/*vueroute)' }`,
  // and leaves the project root as GitLab's ordinary project page --
  // OC::ProjectsController#show only special-cases dashboards. Standalone has
  // no such scope and serves the overview at the root.
  const projectPath = `/${SMORGASBORD_PROJECT}${STANDALONE_UNFURL ? '' : '/-/overview'}`

  before(() => {
    cy.whenEnvironmentAbsent(env, () => {
      cy.createGCPEnvironment({
        environmentName: env,
        shouldCreateExternalResource: true,
        shouldCreateDNS: !USE_UNFURL_DNS,
      })
    })
  })


  it('Can fill out the deployment', () => {
    cy.visit(projectPath)

    function openNewDeployment(title) {
      cy.get('[data-testid="deploy-template-gcp"]').click()

      cy.get('[data-testid="deployment-name-input"]')
        .invoke('val', '')
        .type(title)

      // Next stays disabled until an environment is picked; the fork's dialog
      // does not preselect one either
      cy.get('[data-testid="deployment-environment-select"]').click()
      cy.get(`[data-testid="deployment-environment-selection-${env}"]`).click({force: true})

      cy.window().then(win => { win.openedDialog = true })
      cy.contains('button', 'Next').click()

      // a page still loading behind the dialog must not put its own name back
      cy.location('pathname').should('match', new RegExp(`/deployment-drafts/.*/${title.toLowerCase().replaceAll(' ', '-')}$`))
      cy.get('[data-testid="card-the_app"]').should('exist')
      // a page load would have dropped this, and hidden a dialog that didn't clean up
      cy.window().should('have.property', 'openedDialog', true)
      cy.get('body').should('not.have.class', 'modal-open').and('not.have.css', 'overflow', 'hidden')
      cy.get('.modal-backdrop').should('not.exist')
    }

    // nothing to lose yet, so Back mustn't ask
    const confirmed = cy.stub().returns(true)
    cy.on('window:confirm', confirmed)
    function expectBlueprintPage({asked}) {
      cy.get('[data-testid="project-home-page"]').should('exist').then(() => {
        expect(confirmed.callCount, 'warnings about unsaved changes').to.equal(asked)
      })
      cy.window().should('have.property', 'openedDialog', true)
      cy.get('[data-testid="deployment-name-input"]').should('not.exist')
    }

    // Under other names first: what an abandoned deployment leaves in the page
    // would break saving the last one. Not waiting for the blueprint page to
    // finish loading in between is part of the test.
    openNewDeployment(`Abandoned ${suffix}`)
    cy.go('back')
    expectBlueprintPage({asked: 0})
    openNewDeployment(`Left ${suffix}`)
    cy.wait(1500) // the form stages its starting values a moment after it appears
    cy.get('h1.template-title').click()
    expectBlueprintPage({asked: 0})
    openNewDeployment(`Edited ${suffix}`)
    cy.getInputOrTextarea('[data-testid="oc-input-the_app-text"]').type('unsaved')
    cy.wait(500)
    cy.get('h1.template-title').click()
    expectBlueprintPage({asked: 1})
    openNewDeployment(deploymentTitle)

    // nested properties carry their parent path in the testid, so the
    // object popover's fields are addressable without scoping by the
    // popover's own class
    function fillInputs(path='') {
      const testid = name => `[data-testid="oc-input-the_app-${path}${name}"]`
      cy.getInputOrTextarea(testid('text')).type('hello world')
      cy.getInputOrTextarea(testid('number')).type('12')
      cy.getInputOrTextarea(testid('checkbox')).check({force: true})
      // password is the property carrying the _generate directive.
      // triggerSave is debounced 200ms and re-renders the form, which detaches
      // this button, so let the preceding edits settle first.
      cy.wait(500)
      cy.get(testid('password-generate')).click()
      cy.getInputOrTextarea(testid('textarea')).type('hello world')

      // select/array/environment cover the remaining ComponentMap entries
      // (Select, ArrayItems, EnvironmentTooltip). They only exist once the
      // blueprint carries them; skip loudly rather than fail the contract.
      cy.document().then($d => {
        if (!$d.querySelector(`${testid('select')}, ${testid('array-add')}`)) {
          cy.task('log', `[smorgasbord] blueprint has no select/array/environment properties at "${path}" -- Select, ArrayItems and EnvironmentTooltip are NOT covered`)
          return
        }

        // the widget is not a native <select>, so assert it rendered as the
        // enum widget rather than driving the dropdown
        cy.get(testid('select')).should('have.attr', 'data-input-type', 'enum')

        // ArrayItems: Add appends a row, then the row's input takes a value
        cy.get(testid('array-add')).click()
        cy.getInputOrTextarea(testid('array-value')).last().type('first')

      })
    }

    cy.get('[data-testid="oc-inputs-the_app"]').within(() => {
      fillInputs()
    })

    // `environment` is an additionalProperties map. unfurl assigns map
    // properties a tab_title automatically, so it renders as its own card tab
    // rather than inline -- which is how real blueprints show it too, and it
    // routes EnvironmentTooltip through oc_inputs.vue's tabTooltip rather than
    // FormItem's tooltip prop. The tab is rendered by the card, outside the
    // oc-inputs element, so assert it here rather than inside fillInputs.
    cy.get('[data-testid="tab-environment-the_app"]').should('exist')

    // capture the top-level form before the object popover covers it
    cy.wait(500)
    cy.screenshotElement('[data-testid="oc-inputs-the_app"]', 'formily/the_app-filled')

    cy.get('[data-testid="oc-input-the_app-object_inputs"]').click()

    fillInputs('object_inputs.')

    // and the popover's own form, which renders the same widgets nested
    cy.wait(500)
    cy.screenshotPage('formily/object-popover')

    // clicking outside dismisses it -- el-popover did this by default and the
    // gl-popover port lost it until editable.js took the rule back
    cy.get('body').click(5, 5)
    // by its own nested field, not `.popover-body` -- the validation feedback
    // popovers are .popover-body too and are legitimately on screen here
    cy.get('[data-testid="oc-input-the_app-object_inputs.array-add"]').should('not.exist')

    cy.wait(1000)

    // deploy_button carries four of 2A.2's tooltips and is the only converted
    // file besides oc_card that a spec renders; tooltips are hover-only, so
    // this is the shot that would catch losing one
    cy.get('[data-testid="deploy-button-tooltip"]').trigger('mouseenter')
    cy.get('.gl-tooltip', {timeout: 4000}).should('be.visible').and('not.have.text', '')
    cy.screenshotFloating('.gl-tooltip', 'formily/tooltip-deploy-button', {around: '[data-testid="deploy-button-tooltip"]'})
    cy.get('[data-testid="deploy-button-tooltip"]').trigger('mouseleave')


    /*
     * The same widget set one level down, plus the additionalProperties map.
     * This is what deployments/nested-tabs.cy.js covers, and that spec is
     * fork-only because its container-webapp fixture pulls in the image-source
     * widgets that `#!if !standalone` compiles out. The nesting itself is not
     * fork-only -- the smorgasbord blueprint carries a nested_tabs property
     * with the full widget set, so it is reachable here.
     */
    cy.get('[data-testid="tab-nested_tabs-the_app"]').click()
    cy.wait(500)
    fillInputs('nested_tabs.')
    cy.wait(500)
    // the nested form is its own oc-inputs; the outer testid is the top-level one
    cy.get('[data-testid="oc_inputs"]').should('have.length', 1)
    cy.screenshotElement('[data-testid="oc_inputs"]', 'formily/the_app-nested-tab')

    // an additionalProperties map: Add appends a key/value row rather than a
    // single-value row, which is the one ArrayItems shape the top-level form
    // never renders
    cy.get('[data-testid="tab-environment-the_app"]').click()
    cy.wait(500)
    cy.get('[data-testid="oc-input-the_app-environment.$additionalProperties-add"]').click()
    cy.getInputOrTextarea('[placeholder="key"]').last().type('PORT')
    cy.getInputOrTextarea('[placeholder="value"]').last().type('5000')
    cy.wait(500)

    cy.withStore().then(store => {
      const currentState = JSON.parse(
        JSON.stringify(store.state.templateResources.resourceTemplates)
      )

      currentState.the_app.properties.sort(propertySort)

      // The widget contract: every ComponentMap entry the form rendered put its
      // value into the store. This is the part the Vue 3 migration must not
      // change, and it holds standalone.
      const byName = Object.fromEntries(currentState.the_app.properties.map(p => [p.name, p.value]))
      expect(byName.text, 'text').to.equal('hello world')
      expect(byName.number, 'number').to.equal(12)
      expect(byName.checkbox, 'checkbox').to.equal(true)
      expect(byName.textarea, 'textarea').to.equal('hello world')
      expect(byName.object_inputs, 'object_inputs').to.include({
        text: 'hello world', number: 12, checkbox: true, textarea: 'hello world'
      })
      if ('select' in byName) {
        expect(byName.select, 'select (enum default)').to.equal('alpha')
        expect(byName.array, 'array').to.deep.equal(['first'])
      }

      // the nested tab and the map, which only the fork-only spec used to reach
      expect(byName.nested_tabs, 'nested_tabs').to.include({
        text: 'hello world', number: 12, checkbox: true, textarea: 'hello world'
      })
      expect(byName.environment, 'environment map').to.deep.equal({PORT: '5000'})



      cy.get('[data-testid="save-draft-btn"]').click()

      // Saving navigates with window.location.href. Not the flash, which
      // main.vue deletes once rendered, and not the drafts route, which the
      // editor is on before saving: a finished save drops `ts` from the URL.
      // The reload makes the store the server's.
      cy.url().should('not.include', 'ts=')
      cy.reload()
      cy.get('[data-testid="card-the_app"]').should('exist')

      // A generated secret is committed as a {get_env} reference; the value
      // goes where secrets go (standalone: local/unfurl.yaml, outside git; on
      // Unfurl Cloud: CI variables). The client store keeps the literal, which
      // is harmless only as long as no commit ever carries it.
      if (STANDALONE_UNFURL) {
        const literals = [byName.password, byName.object_inputs?.password, byName.nested_tabs?.password].filter(v => typeof v == 'string' && v)
        expect(literals, 'generated passwords').to.have.length.greaterThan(0)
        const dir = String(Cypress.env('DASHBOARD_DEST')).replace(/^local:/, '')
        literals.forEach(lit => {
          // through the environment: a generated value can hold shell metacharacters
          cy.exec(`cd "${dir}" && git log -p --all | grep -cF -- "$LIT"`, {env: {LIT: lit}, failOnNonZeroExit: false})
            .its('stdout').then(count => expect(Number(count), 'commits carrying a generated password').to.equal(0))
        })
        cy.exec(`cd "${dir}" && git grep -h -A1 "password:" HEAD -- '*/ensemble.yaml'`, {failOnNonZeroExit: false})
          .its('stdout').should('include', 'get_env:')
      }

      cy.withStore().then(store => {
        const newState = JSON.parse(
          JSON.stringify(store.state.templateResources.resourceTemplates)
        )

        newState.the_app.properties.sort(propertySort)

        // FIXME these don't match because generate is blown away from the value
        // value vs default
        // expect(currentState.the_app.properties.find(p => p.name == 'text'))
        //   .to.deep.equal(newState.the_app.properties.find(p => p.name == 'text'))

        // What was entered must come back. Passwords are skipped: the server
        // stores a secret as a {get_env: <VAR>} reference. So are inputs left
        // unset, which come back with their schema defaults. A type keeps its
        // name, but Unfurl Cloud qualifies it by the deployment once saved.
        const differences = (entered, reloaded, path = '') => {
          if (entered === undefined || path.endsWith('.password') || entered?.name == 'password') return []
          if (path.endsWith('.type') && typeof entered == 'string' && typeof reloaded == 'string') {
            entered = entered.split('@')[0]
            reloaded = reloaded.split('@')[0]
          }
          if (JSON.stringify(entered) === JSON.stringify(reloaded)) return []
          if (entered && reloaded && typeof entered == 'object' && typeof reloaded == 'object') {
            return Object.keys(entered).flatMap(k => differences(entered[k], reloaded[k], `${path}.${k}`))
          }
          return [`${path}: ${JSON.stringify(entered)} -> ${JSON.stringify(reloaded)}`]
        }
        const changed = differences(currentState.the_app, newState.the_app, 'the_app')
        // chai truncates an array in its message
        if (changed.length) throw new Error(`saved and reloaded differ:\n${changed.join('\n')}`)
      })
    })

    // the deployments list opens an environment without loading a page
    cy.visit(dashboardPath('/-/deployments'))
    cy.contains('a', env).should('be.visible')
    cy.window().then(win => { win.sawDeployments = true })
    cy.contains('a', env).click()
    cy.location('pathname').should('include', `/-/environments/${env}`)
    cy.contains('button', 'Add External Resource').should('exist')
    cy.window().should('have.property', 'sawDeployments', true)
  })
})
