// ***********************************************
// This example commands.js shows you how to
// create various custom commands and overwrite
// existing commands.
//
// For more comprehensive examples of custom
// commands please read more here:
// https://on.cypress.io/custom-commands
// ***********************************************
//
//
// -- This is a parent command --
// Cypress.Commands.add('login', (email, password) => { ... })
//
//
// -- This is a child command --
// Cypress.Commands.add('drag', { prevSubject: 'element'}, (subject, options) => { ... })
//
//
// -- This is a dual command --
// Cypress.Commands.add('dismiss', { prevSubject: 'optional'}, (subject, options) => { ... })
//
//
// -- This will overwrite an existing command --
// Cypress.Commands.overwrite('visit', (originalFn, url, options) => { ... })
//
//

const {DIR: FIXTURE_DIR} = require('../../scripts/src/fixture-pages.js')
import './deployment-row-menu' // used by undeploy

/*
 * GitLab 19 turns on @gitlab/ui's accessibleDisabledButton: a disabled
 * GlButton carries aria-disabled="true" instead of the native attribute and
 * drops the clicks it gets. Cypress waits out only the native one, so on
 * Unfurl Cloud it clicks a button that is still disabled and the click goes
 * nowhere, and `be.disabled` can never pass. Standalone renders the native
 * attribute. Both are handled the same here.
 */
const ARIA_DISABLED = '[aria-disabled="true"]'

chai.use(_chai => {
  for (const [name, disabled] of [['disabled', true], ['enabled', false]]) {
    _chai.Assertion.overwriteProperty(name, _super => function() {
      const $el = this._obj
      if (!Cypress.dom.isJquery($el)) return _super.call(this)
      const isDisabled = $el.is(':disabled') || $el.is(ARIA_DISABLED)
      this.assert(
        isDisabled === disabled,
        `expected #{this} to be ${name} (natively or by aria-disabled)`,
        `expected #{this} not to be ${name} (natively or by aria-disabled)`,
      )
    })
  }
})

Cypress.Commands.overwrite('click', (click, subject, ...args) => {
  // cy.type clicks through here from inside its own command, where queueing
  // more commands is an error -- so queue only when there is something to wait for
  if (!Cypress.dom.isJquery(subject) || !subject.closest(ARIA_DISABLED).length) return click(subject, ...args)
  const options = args.find(arg => arg && typeof arg === 'object') || {}
  // as Cypress's own force skips its disabled check
  if (options.force) return click(subject, ...args)
  return cy.wrap(subject, {log: false, timeout: options.timeout})
    .should($el => expect($el.closest(ARIA_DISABLED), 'aria-disabled ancestor of the click target').to.have.length(0))
    .then($el => click($el, ...args))
})
import './undeploy' // should be imported before run-recreate-deployment
import './run-recreate-deployment'
import './create-aws-environment'
import './create-az-environment'
import './create-gcp-environment'
import './create-digitalocean-environment'
import './create-kubernetes-environment'
import './create-generic-environment'
import './environments'
import './github'
import './ci-jobs'
import 'cypress-wait-until'
import 'cypress-file-upload'
import {dashboardPath} from './dashboard-path'
import {signIn, impersonateUser, signOut} from './auth'
import {DANGER_ALERT} from './alerts'

const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const USERNAME = Cypress.env('OC_USERNAME')
const PASSWORD = Cypress.env('OC_PASSWORD')
const DEPLOY_IMAGE = Cypress.env('DEPLOY_IMAGE')
const MOCK_DEPLOY = Cypress.env('UNFURL_MOCK_DEPLOY') || Cypress.env('MOCK_DEPLOY')
const INTEGRATION_TEST_ARGS = Cypress.env('INTEGRATION_TEST_ARGS')
const UNFURL_SERVER_URL = Cypress.env('UNFURL_SERVER_URL')
const UNFURL_VALIDATION_MODE = Cypress.env('UNFURL_VALIDATION_MODE') || Cypress.env('VALIDATION_MODE')
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')

function whenUnfurlGUI(cb) {
  cy.window().then(win => {
    if(win.gon.unfurl_gui) {
      cb()
    }
  })
}

function whenGitlab(cb) {
  cy.window().then(win => {
    if(!win.gon.unfurl_gui) {
      cb()
    }
  })
}

function withStore(cb) {
  // $store is assigned as the app boots, so it is legitimately absent on the
  // first polls -- reading through it unguarded threw out of waitUntil instead
  // of retrying, which failed instantly on any page slower than standalone
  return cy.waitUntil(() => cy.window().then(win => {
    if(win.$store?.getters?.environmentsAreReady) {
      cb && cb(win.$store)
      return cy.wrap(win.$store)
    }
    else {return false}
  }), {
    timeout: BASE_TIMEOUT * 2,
    interval: 500,
    // say why: a bare "Timed out retrying" doesn't tell a store that never booted from environments that never loaded
    errorMsg: () => {
      const store = window.top?.document.querySelector('iframe.aut-iframe')?.contentWindow?.$store
      if(!store) return 'withStore: the page has no $store'
      const errors = (store.getters.errors || []).map(e => `${e.severity}: ${e.message}`)
      return `withStore: environmentsAreReady is ${store.getters.environmentsAreReady}; errors: ${JSON.stringify(errors).slice(0, 800)}`
    },
  })
}

function assertNoErrors() {
  cy.get(DANGER_ALERT).should('not.exist')
  withStore().then(store => store.getters).should('have.property', 'hasCriticalErrors', false)
}

function getInputOrTextarea(selector) {
  return cy.get(`input${selector}, textarea${selector}, ${selector} input`)
}

// The tail only: a trace-logged dry run can print tens of megabytes, and
// cy.task hangs passing that to the terminal. run-unfurl.sh keeps the whole
// output in /tmp/dryrun-unfurl-<spec>-<deployment>-<time>.log.
const EXEC_LOG_TAIL = 200000
const tail = text => text && text.length > EXEC_LOG_TAIL
  ? `[... ${text.length - EXEC_LOG_TAIL} characters cut]\n${text.slice(-EXEC_LOG_TAIL)}`
  : text

function execLoud(...args) {
  return cy.exec(...args).then(async result => {
    // not the result itself: browser console output is forwarded to the terminal too
    console.log(args[0], {exitCode: result.exitCode ?? result.code, stdout: result.stdout?.length, stderr: result.stderr?.length})
    cy.task('log', `[${args[0]}][stdout]\n${tail(result.stdout)}`)
    cy.task('error', `[${args[0]}][stderr]\n${tail(result.stderr)}`)
    return cy.wrap(result)
  })
}

function login(username, password, impersonate) {
  if(!(username && password)) return

  signIn(username, password)

  if(impersonate) {
    impersonateUser(impersonate)

    if(INTEGRATION_TEST_ARGS.dashboardRepo) {
      cy.visit(dashboardPath(``))
    }
  }
}

function logout() {
  signOut()
}


Cypress.Commands.add('whenGitlab', whenGitlab)
Cypress.Commands.add('whenUnfurlGUI', whenUnfurlGUI)
Cypress.Commands.add('withStore', withStore)
Cypress.Commands.add('assertNoErrors', assertNoErrors)
Cypress.Commands.add('getInputOrTextarea', getInputOrTextarea)
Cypress.Commands.add('execLoud', execLoud)
Cypress.Commands.add('login', login)
Cypress.Commands.add('logout', logout)

/*
 * A fullPage capture scrolls and stitches, so anything pinned to the viewport
 * is redrawn in every slice -- the nav bar ends up repeating down the image.
 *
 * Hide those elements for the shot rather than un-pinning them. A fixed
 * element is already out of the document flow, so hiding it changes nothing
 * else; setting `position: static` instead puts it *into* flow, which grew
 * every page by the nav's height and re-parented absolutely-positioned
 * descendants (the environment page's credential card landed on top of the
 * provider row). Sticky elements are in flow, so they only lose their pinning.
 *
 * The nav comes from public/index.html, not oc-pages, so it is not a surface
 * the migration needs to photograph.
 *
 * Pass {selector} to shoot one element instead of the page.
 */
/*
 * A capture taken while a web font or the icon sprite is still loading shows
 * the fallback font -- for table.vue's bare 'Noto Sans', the default serif --
 * and blank icons, and nothing fails.
 */
function waitForAssets() {
  cy.document({log: false}).then(doc => doc.fonts.ready)
  cy.document({log: false}).should(doc => {
    // an entry is named for the first <use> that fetched it, fragment included
    const loaded = new Set(doc.defaultView.performance.getEntriesByType('resource').map(e => e.name.split('#')[0]))
    const sprites = new Set([...doc.querySelectorAll('use')]
      .map(use => use.getAttribute('href') || use.getAttribute('xlink:href') || '')
      .filter(href => href && !href.startsWith('#'))
      .map(href => new URL(href.split('#')[0], doc.baseURI).href))
    expect([...sprites].filter(url => !loaded.has(url)), 'icon sprites still loading').to.be.empty
  })
}

function screenshotStable(name, {selector, keepFixed, ...options} = {}) {
  waitForAssets()
  cy.document().then(doc => {
    const restore = []
    // keepFixed is for when the fixed element IS the subject -- a modal, an
    // overlay. Hiding those would photograph an empty page.
    const subject = keepFixed && selector ? doc.querySelector(selector) : null
    doc.querySelectorAll('*').forEach(el => {
      if (subject && (el === subject || el.contains(subject) || subject.contains(el))) return
      const pos = doc.defaultView.getComputedStyle(el).position
      if (pos === 'fixed') {
        restore.push([el, 'display', el.style.display])
        el.style.display = 'none'
      } else if (pos === 'sticky') {
        restore.push([el, 'position', el.style.position])
        el.style.position = 'relative'
      }
    })
    doc.__cyPinnedRestore = restore
  })

  if (selector) {
    cy.get(selector).screenshot(name, {overwrite: true, ...options})
  } else {
    cy.screenshot(name, {capture: 'fullPage', overwrite: true, ...options})
  }

  cy.document().then(doc => {
    ;(doc.__cyPinnedRestore || []).forEach(([el, prop, prev]) => { el.style[prop] = prev })
    doc.__cyPinnedRestore = null
  })
}

Cypress.Commands.add('screenshotPage', (name, options) => screenshotStable(name, options))
Cypress.Commands.add('screenshotElement', (selector, name, options) =>
  screenshotStable(name, {selector, ...options}))

/*
 * Element screenshot of something fixed-position -- a gl-modal, an overlay.
 * screenshotStable hides fixed elements so a full-page capture does not repeat
 * the sticky nav down the page; that reasoning does not apply when the fixed
 * element is what you are photographing.
 */
Cypress.Commands.add('screenshotOverlay', (selector, name, options) =>
  screenshotStable(name, {selector, keepFixed: true, ...options}))

/*
 * Element screenshot of something positioned against its target by
 * floating-ui -- from @gitlab/ui 144, every v-gl-tooltip. Cypress scrolls an
 * element into view before shooting it, the tooltip then follows its target,
 * and the crop lands where it used to be. Clip the viewport instead, so
 * nothing scrolls.
 *
 * `around` names the element it floats against; the clip then takes in both,
 * so the shot shows where the tooltip sits, not just what it says.
 */
Cypress.Commands.add('screenshotFloating', (selector, name, {around, ...options} = {}) => {
  waitForAssets()
  cy.get(selector).should('be.visible').then($el => {
    const doc = $el[0].ownerDocument
    const target = around && doc.querySelector(around)
    if (around && !target) throw new Error(`screenshotFloating: nothing matches ${around}`)
    const rects = [$el[0], target].filter(Boolean).map(el => el.getBoundingClientRect())
    const x = Math.max(0, Math.min(...rects.map(r => r.left)))
    const y = Math.max(0, Math.min(...rects.map(r => r.top)))
    const right = Math.min(doc.defaultView.innerWidth, Math.max(...rects.map(r => r.right)))
    const bottom = Math.min(doc.defaultView.innerHeight, Math.max(...rects.map(r => r.bottom)))
    const clip = {x, y, width: right - x, height: bottom - y}
    let taken
    cy.screenshot(name, {capture: 'viewport', clip, overwrite: true, ...options,
      onAfterScreenshot: (_, props) => { taken = props.dimensions }})
    // A capture shorter than the viewport cuts the clip off silently.
    cy.then(() => {
      if (taken && (Math.abs(taken.width - clip.width) > 1 || Math.abs(taken.height - clip.height) > 1)) {
        throw new Error(`screenshotFloating: ${name} came out ${taken.width}x${taken.height}, not ${Math.round(clip.width)}x${Math.round(clip.height)}`)
      }
    })
  })
})

/*
 * Visit a fixture page built into dist/fixtures/ -- see
 * scripts/src/fixture-pages.js for what lives there and why the release
 * tarball leaves the directory out.
 *
 * `unfurl serve --gui` sends every request whose Accept includes text/html to
 * its project-document handler, which resolves the path as a project and 404s
 * for anything else, so these are built but unreachable by navigation. Their
 * hashed js/css subresources are fine: those requests don't ask for html, so
 * they take the static-file branch.
 *
 * Stubbing just the document is enough, and keeps this out of the server.
 */
Cypress.Commands.add('visitBuiltPage', (filename, query = '', options = {}) => {
  const built = `${FIXTURE_DIR}/${filename}`
  cy.readFile(`dist/${built}`).then(html => {
    cy.intercept('GET', `**/${built}*`, {
      statusCode: 200,
      headers: {'content-type': 'text/html; charset=utf-8'},
      body: html,
    })
  })
  cy.visit(`/${built}${query}`, options)
})

/*
 * External users get a 403 from /projects/new, which reaches the spec as an
 * opaque `cy.visit() failed trying to load` with no mention of permissions.
 * The harness creates users --external 1 by default, so any spec that creates
 * a project through the UI needs EXTERNAL=0 and should say so up front rather
 * than fail three commands later.
 */
Cypress.Commands.add('requireProjectCreation', () => {
  expect(
    String(Cypress.env('EXTERNAL')),
    'this spec creates a project through the UI, which external users cannot do -- run it with EXTERNAL=0'
  ).to.equal('0')
})
