describe('oc_inputs fixture', () => {
  const pageErrors = []
  before(() => {
    Cypress.on('window:before:load', win => {
      win.addEventListener('error', e => pageErrors.push(e.message))
      const orig = win.console.error.bind(win.console)
      win.console.error = (...a) => { pageErrors.push(String(a[0])); orig(...a) }
    })
    Cypress.on('uncaught:exception', err => { pageErrors.push(err.message); return false })
  })

  it('renders every ComponentMap widget and round-trips a value', () => {
    cy.visitBuiltPage('form-fixture.html')
    cy.get('[data-testid="oc-inputs-form"]', {timeout: 20000}).should('exist')

    const t = n => `[data-testid="oc-input-fixture-${n}"]`
    ;['text','textarea','number','checkbox','select','password','array','object'].forEach(n => {
      cy.get(t(n)).should('exist')
    })

    cy.getInputOrTextarea(t('text')).type('hello world')
    cy.wait(600)
    cy.window().then(win => {
      expect(win.$store.state.saved, 'updateProperty payload').to.have.property('text', 'hello world')
    })
    cy.screenshotPage('formily/fixture')
    cy.then(() => { cy.task('log', `[fixture] page errors: ${JSON.stringify(pageErrors.slice(0,8))}`) })
  })

  it('shows on a checkbox the value it has, and saves what it shows', () => {
    cy.visitBuiltPage('form-fixture.html', '?booleans')
    cy.get('[data-testid="oc-inputs-form"]', {timeout: 20000}).should('exist')

    const box = name => cy.get(`[data-testid="oc-input-fixture-${name}"]`)
      .then($el => $el.is(':checkbox') ? $el : $el.find(':checkbox'))
    const shows = (name, ticked) => box(name).should(ticked ? 'be.checked' : 'not.be.checked')
    const startsTicked = {
      unset: false, unsetEnv: false, savedEnv: false, envFalse: false, envYes: true, savedFalse: false,
      savedTrue: true, defaultFalse: false, defaultTrue: true
    }

    Object.entries(startsTicked).forEach(([name, ticked]) => shows(name, ticked))
    shows('constTrue', true)
    box('constTrue').should('be.disabled')
    cy.window().its('$store.state.saved').should('deep.equal', {})

    // three clicks: the first can look right while the value is stuck
    Object.entries(startsTicked).forEach(([name, ticked]) => {
      for (const expected of [!ticked, ticked, !ticked]) {
        box(name).click({force: true})
        shows(name, expected)
        cy.window().its('$store.state.saved').should('have.property', name, expected)
      }
    })
  })
})
