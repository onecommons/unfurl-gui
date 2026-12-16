// ***********************************************************
// This example support/index.js is processed and
// loaded automatically before your test files.
//
// This is a great place to put global configuration and
// behavior that modifies Cypress.
//
// You can change the location of this file or turn off
// automatically serving support files with the
// 'supportFile' configuration option.
//
// You can read more here:
// https://on.cypress.io/configuration
// ***********************************************************

// Import commands.js using ES2015 syntax:
import 'cypress-fail-fast'
import './commands'
import {dashboardPath} from './dashboard-path'
import {signIn, impersonateUser, interceptSignInPassword} from './auth'

const USERNAME = Cypress.env('OC_USERNAME')
const PASSWORD = Cypress.env('OC_PASSWORD')
const GENERATED_PASSWORD = Cypress.env('GENERATED_PASSWORD')
const IMPERSONATE = Cypress.env('OC_IMPERSONATE')
// specs that must see the site signed out. Not all of 00_visitor: light_mode,
// mobile_layout and route_smoke open the test user's dashboard
const SIGNED_OUT_SPECS = ['crawl_blueprints.cy.js']
const SIGNED_OUT = SIGNED_OUT_SPECS.includes(Cypress.spec.name)
const MOCK_DEPLOY = Cypress.env('UNFURL_MOCK_DEPLOY') || Cypress.env('MOCK_DEPLOY')
const DEPLOY_IMAGE = Cypress.env('DEPLOY_IMAGE')
const DEPLOY_TAG = Cypress.env('DEPLOY_TAG') // no longer in use
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')
const DEFAULT_NAMESPACE = Cypress.env('DEFAULT_NAMESPACE')
const INTEGRATION_TEST_ARGS = Cypress.env('INTEGRATION_TEST_ARGS')

const UNFURL_SERVER_URL = Cypress.env('UNFURL_SERVER_URL')
const UNFURL_CLOUDMAP_PATH = Cypress.env('UNFURL_CLOUDMAP_PATH')
const UNFURL_PACKAGE_RULES = Cypress.env('UNFURL_PACKAGE_RULES')
const STANDALONE_UNFURL = Cypress.env('STANDALONE_UNFURL')

const UNFURL_VALIDATION_MODE = Cypress.env('UNFURL_VALIDATION_MODE') || Cypress.env('VALIDATION_MODE')

const EXTERNAL = Cypress.env('EXTERNAL')

function setIntercept() {
  if(UNFURL_SERVER_URL) {
    cy.task('log', `Setting intercept for ${UNFURL_SERVER_URL}`)
    cy.intercept('/services/unfurl-server/*', (req) => {
      req.url = req.url.replace(/.*services\/unfurl-server/, UNFURL_SERVER_URL)
    })
    // figure out how to get around cypress messing with iframe events
    // win.sessionStorage['unfurl_gui:unfurl-server-url'] = UNFURL_SERVER_URL
  }
}

const origLog = Cypress.log

// don't waste memory logging XHR requests
Cypress.log = function (opts, ...other) {
  if ( ['fetch', 'xhr', 'wrap'].includes( opts.displayName )) {
    return
  }
  try {
    if ( opts.message?.includes("TypeError: ") ) {
      console.warn(opts.message)
      return
    }
  } catch(e) {console.error(opts)}
  return origLog(opts, ...other)
}

// Browser-side diagnostics are buffered rather than pushed through cy.task at
// the moment they happen. cy.task called from a console hook or a window event
// enqueues a command *inside* whatever query chain is retrying, which breaks
// the chain -- the next query then yields null ("expected null to exist",
// "cy.find() ... subject received was null") even though the element is there.
const LOG_BUF = []
const emit = line => { if (LOG_BUF.length < 800) LOG_BUF.push(line) }
function flushLogs() {
  if (!LOG_BUF.length) return
  const lines = LOG_BUF.splice(0, LOG_BUF.length)
  cy.task('log', lines.join('\n'), {log: false})
}
afterEach(flushLogs)

before(() => {
  Cypress.on('window:before:load', win => {
    // Chrome's default 10 frames truncates exactly where it matters: vuex's
    // strict-mode watcher runs synchronously off the proxy set trap, so the
    // code that actually mutated state sits below the cut.
    try { win.Error.stackTraceLimit = 60 } catch (_) {}
    // The screenshot helpers wait for the icon sprite's entry here; the default
    // 250 fills on a long spec and drops every later entry.
    win.performance.setResourceTimingBufferSize(20000)
    // Requests the page sent and has not had answered, for the fail hook:
    // resource timing lists only finished ones, so it cannot tell a reply that
    // never arrived from a request never sent. An XHR's readyState says how far
    // it got: 1 sent, 2 headers in, 3 body arriving.
    const pending = win.__cyPendingRequests = new Map()
    const xhrProto = win.XMLHttpRequest.prototype
    const {open: xhrOpen, send: xhrSend} = xhrProto
    xhrProto.open = function(method, url, ...rest) {
      this.__cyRequest = `${method} ${url}`
      return xhrOpen.call(this, method, url, ...rest)
    }
    xhrProto.send = function(...args) {
      pending.set(this, {request: this.__cyRequest, start: win.performance.now()})
      this.addEventListener('loadend', () => pending.delete(this))
      return xhrSend.apply(this, args)
    }
    const winFetch = win.fetch
    win.fetch = function(input, init) {
      const key = {}
      const url = typeof input == 'string' ? input : String(input.url || input)
      pending.set(key, {request: `${(init && init.method) || 'GET'} ${url} (fetch, until headers)`, start: win.performance.now()})
      return winFetch.call(this, input, init).finally(() => pending.delete(key))
    }
    console.log(win.gc)
    typeof win.gc == 'function' && win.gc()
    // Pipe browser console output into cypress task logs so we can see why
    // the SPA renders its 404 overlay during the local cypress run.
    const serialize = a => {
      if (a == null) return String(a)
      if (a instanceof Error) return `Error: ${a.message} | ${(a.stack || '').replace(/\n/g, ' \\n ')}`
      if (typeof a === 'object') {
        const proto = Object.getOwnPropertyNames(a)
        try { return JSON.stringify(a, proto.length ? proto : undefined) } catch (_) { return String(a) }
      }
      return String(a)
    }
    for (const level of ['log', 'warn', 'error']) {
      const orig = win.console[level].bind(win.console)
      win.console[level] = (...args) => {
        try {
          const msg = args.map(serialize).join(' ').replace(/\n/g, ' \\n ')
          emit(`[browser ${level}] ${msg}`)
          // When Apollo throws `Cannot create property '__typename' on number 'X'`,
          // dump where in the most-recent export payload that numeric value lives,
          // plus a synthesized stack so we can see the call site.
          if (level === 'error' && /Cannot create property '__typename' on number/.test(msg)) {
            const numMatch = msg.match(/'([0-9.eE+-]+)'/)
            const target = numMatch ? Number(numMatch[1]) : null
            const recent = win.__lastExportResponse
            const findPaths = (obj, want, path = [], out = []) => {
              if (typeof obj === 'number' && obj === want) out.push(path.join('.'))
              else if (obj && typeof obj === 'object') {
                for (const k of Object.keys(obj)) findPaths(obj[k], want, [...path, k], out)
                if (out.length > 20) return out
              }
              return out
            }
            const paths = target != null && recent ? findPaths(recent.body, target).slice(0, 20) : []
            const diag = {
              url: win.location && win.location.href,
              target,
              foundIn: recent ? recent.url : '(no recent export response captured)',
              paths,
              stack: new Error('apollo __typename trap').stack
            }
            emit(`[diag __typename] ${JSON.stringify(diag).slice(0, 2000)}`)
          }
        } catch (_) {}
        orig(...args)
      }
    }
    // Stash the most recent /export?format=* response on win so the
    // __typename diag above can walk it for the offending numeric value.
    // The SPA uses axios (XMLHttpRequest under the hood), not fetch, so
    // wrap XHR.open + a load listener to capture responses.
    win.__lastExportResponse = null
    const XHR = win.XMLHttpRequest
    if (XHR) {
      const origOpen = XHR.prototype.open
      XHR.prototype.open = function (method, url, ...rest) {
        this.__url = url
        return origOpen.call(this, method, url, ...rest)
      }
      const origSend = XHR.prototype.send
      XHR.prototype.send = function (...args) {
        this.addEventListener('load', () => {
          try {
            if (this.__url && /\/export\?format=/.test(this.__url)) {
              const body = JSON.parse(this.responseText)
              win.__lastExportResponse = { url: this.__url, body }
            }
          } catch (_) {}
        })
        return origSend.apply(this, args)
      }
    }
    win.addEventListener('error', e => {
      emit(`[browser windowerror] ${e.message} at ${e.filename}:${e.lineno}:${e.colno} stack=${(e.error && e.error.stack || '').replace(/\n/g, ' \\n ')}`)
    })
    win.addEventListener('unhandledrejection', e => {
      const r = e.reason
      const msg = r instanceof Error ? `${r.message} | ${(r.stack || '').replace(/\n/g, ' \\n ')}` : serialize(r)
      emit(`[browser unhandledrejection] ${msg}`)
    })
    // Catch notFoundError() calls explicitly with a stack trace so we know
    // which component triggered the 404 overlay.
    const origCreateElement = win.document.createElement.bind(win.document)
    win.document.createElement = function (tag) {
      const el = origCreateElement(tag)
      const origSetAttribute = el.setAttribute.bind(el)
      el.setAttribute = function (name, value) {
        if (name === 'id' && value === '404-overlay') {
          const stack = new Error('notFoundError() called here').stack
          emit(`[browser 404-overlay] ${stack}`)
        }
        return origSetAttribute(name, value)
      }
      return el
    }
  })

  Cypress.on('uncaught:exception', (err, runnable) => {
    // Cypress's own runner throws `Cannot read properties of undefined (reading 'set')`
    // from ProxyLogging.logIncomingRequest while decoding a websocket message — a
    // cypress-internal bug that surfaces here as a SUT uncaught exception. Swallow
    // it silently so it doesn't pollute the log; the existing return-false already
    // prevents it from failing the test.
    if (err.stack && err.stack.includes('ProxyLogging.logIncomingRequest')) {
      return false
    }
    emit(`[browser uncaught] ${err.message}\n${err.stack}`)
    return false
  })

  // Per-command trace into cy.task('log') so the failing command
  // shows in the run output. Cypress's Test Runner UI displays
  // commands, but a headless run only logs the raw failure text.
  // Trace commands into an array in the spec frame rather than through
  // cy.task: a task enqueued from command:start lands at the tail of the
  // hook's queue and is dropped when the queue aborts, so the failing
  // command is exactly the one that never gets logged.
  const TRACE = []
  const t0 = Date.now()
  const dumpTrace = (label) => {
    if (!TRACE.length) return
    cy.task('log', `[trace ${label}] ${JSON.stringify(TRACE.slice(-80))}`, {log: false})
    TRACE.length = 0
  }

  Cypress.on('command:start', (cmd) => {
    try {
      const name = cmd.attributes && cmd.attributes.name
      const args = cmd.attributes && cmd.attributes.args
      if (name && !['task', 'wrap', 'then', 'window', 'document'].includes(name)) {
        const argRepr = (args || []).map(a => {
          if (a == null) return String(a)
          if (typeof a === 'string') return a.length > 80 ? a.slice(0, 80) + '…' : a
          if (typeof a === 'function') return 'fn'
          if (typeof a === 'object') return '{…}'
          return String(a)
        }).join(', ')
        TRACE.push(`+${((Date.now() - t0) / 1000).toFixed(1)}s ${name}(${argRepr})`)
      }
    } catch(_) {}
  })

  // On test failure, dump a snapshot of the DOM and the cypress
  // command queue tail so we can see what was on screen and which
  // step the assertion fired against. Helps when failures look like
  // "expected null to exist" with no element context.
  Cypress.on('fail', (err, runnable) => {
    try {
      // Which runnable failed (test body vs which hook) and on which command,
      // stated rather than inferred -- mocha attributes an afterEach failure
      // to the test that just ran, so the reporter line cannot tell them apart.
      try {
        const cur = cy.state('current')
        const curArgs = (cur && cur.get('args') || []).map(a =>
          typeof a === 'string' ? a.slice(0, 60) : (typeof a === 'object' ? '{…}' : String(a))).join(', ')
        cy.task('log', `[fail where] type=${runnable && runnable.type} hook=${runnable && runnable.hookName} title=${runnable && runnable.title}`, {log: false})
        cy.task('log', `[fail command] ${cur && cur.get('name')}(${curArgs})`, {log: false})
        cy.task('log', `[fail message] ${err && err.message && err.message.split('\n')[0]}`, {log: false})
      } catch(e) { cy.task('log', `[fail where] unreadable: ${e.message}`, {log: false}) }
      flushLogs()
      dumpTrace('at-failure')
      const win = cy.state('window')
      if (win && win.document) {
        const card = Array.from(win.document.querySelectorAll('[data-testid^="card-"]'))
          .map(el => el.getAttribute('data-testid')).slice(0, 20)
        const testidsAll = Array.from(win.document.querySelectorAll('[data-testid]'))
          .map(el => el.getAttribute('data-testid')).slice(0, 80)
        const url = win.location && win.location.href
        cy.task('log', `[fail url] ${url}`, {log: false})
        try {
          const st = win.$store && win.$store.state
          const envs = (st && st.environments && st.environments.projectEnvironments) || []
          cy.task('log', `[fail store envs] ${JSON.stringify(envs.map(e => e && e.name))}`, {log: false})
          cy.task('log', `[fail envsReady] ${win.$store && win.$store.getters && win.$store.getters.environmentsAreReady}`, {log: false})
        } catch(e) { cy.task('log', `[fail store envs] unreadable: ${e.message}`, {log: false}) }
        try {
          const st = win.$store && win.$store.state
          cy.task('log', `[fail blueprint loaded] ${st && st.project_application_blueprint && st.project_application_blueprint.loaded}`, {log: false})
          cy.task('log', `[fail store errors] ${JSON.stringify(st && st.errors).slice(0, 400)}`, {log: false})
          // Resource timing lists only requests that finished: one the page
          // still waits on is absent, not slow.
          const finished = win.performance.getEntriesByType('resource')
            .filter(e => e.initiatorType == 'fetch' || e.initiatorType == 'xmlhttprequest')
            .slice(-15)
            .map(e => {
              const u = new URL(e.name)
              const query = [...u.searchParams].filter(([k]) => k != 'auth_project')
                .map(([k, v]) => `${k}=${v}`).join('&').slice(0, 60)
              return `${Math.round(e.startTime)}-${Math.round(e.responseEnd)}ms ${u.pathname} ${query}`
            })
          cy.task('log', `[fail finished requests (last 15)] ${JSON.stringify(finished)}`, {log: false})
          const now = win.performance.now()
          const waiting = [...(win.__cyPendingRequests || new Map())].map(([key, {request, start}]) => {
            const state = key.readyState != null ? ` readyState=${key.readyState}` : ''
            const shown = String(request).replace(win.location.origin, '').replace(/auth_project=[^&]*&?/, '').slice(0, 140)
            return `${Math.round(now - start)}ms${state} ${shown}`
          })
          cy.task('log', `[fail pending requests] ${JSON.stringify(waiting)}`, {log: false})
        } catch(e) { cy.task('log', `[fail page state] unreadable: ${e.message}`, {log: false}) }
        cy.task('log', `[fail card-* testids] ${JSON.stringify(card)}`, {log: false})
        cy.task('log', `[fail all testids (80 max)] ${JSON.stringify(testidsAll)}`, {log: false})
        const bodyHtml = win.document.body && win.document.body.innerHTML
        if (bodyHtml) {
          cy.task('writeArtifact', {artifactName: `fail-dom-${Date.now()}.html`, data: bodyHtml})
        }
      }
    } catch (e) { try { cy.task('log', `[fail hook error] ${e.message}`, {log: false}) } catch(_) {} }
    throw err
  })
  if(SIGNED_OUT) return

  interceptSignInPassword()

  // see ./auth -- these post to the sign-in endpoint rather than typing into a
  // form that GitLab 19 no longer renders the same way
  if(USERNAME && PASSWORD) {
    signIn(USERNAME, PASSWORD)
    if(IMPERSONATE) impersonateUser(IMPERSONATE)
  } else if(GENERATED_PASSWORD && IMPERSONATE) {
    signIn(IMPERSONATE, GENERATED_PASSWORD)

    // a user created moments ago is redirected to the welcome form; there is no
    // endpoint worth posting blind, so drive it if it appears
    cy.visit('/')
    cy.document().then(doc => {
      if(doc.querySelector('form[action="/users/sign_up/welcome"]')) {
        const selection = EXTERNAL == '0'? 'software_developer': 'other'
        cy.contains('label', 'Choose User Interface').next().select(selection)
        cy.get('[data-qa-selector="get_started_button"]').click()
      }
    })
  } else {
    cy.visit('/')
  }

  if(INTEGRATION_TEST_ARGS.dashboardRepo) {
    cy.visit(dashboardPath(``))
  }

  setIntercept()

})

beforeEach(() => {
  interceptSignInPassword()
  setIntercept()

  // Both concerns in one handler, because a later cy.intercept on this route
  // shadows this one rather than chaining: a spec that registers its own (
  // gcp_sign_in does) means nothing here runs for that request at all. Which
  // also means the package rules above are silently dropped in those specs.
  cy.intercept('POST', /^.*\/-\/deployments\/new$/, (req) => {
    if(UNFURL_PACKAGE_RULES) {
      req.body.pipeline.variables_attributes.push({
        key: 'UNFURL_PACKAGE_RULES',
        masked: false,
        secret_value: UNFURL_PACKAGE_RULES,
        variable_type: 'unencrypted_var',
      })
    }

    // Every job in onecommons/ci is gated on WORKFLOW, so a missing or empty
    // one yields an empty pipeline and a 400 whose body never reaches the
    // browser log -- leaving the deployment with no job at all. Buffered, not
    // cy.task'd: a task raised from here lands inside whatever chain is
    // retrying and breaks it.
    const vars = req.body?.pipeline?.variables_attributes || []
    const workflow = vars.find(v => v.key == 'WORKFLOW')
    emit(`[deploy-post] WORKFLOW=${JSON.stringify(workflow?.secret_value ?? workflow?.value)} ` +
         `keys=${JSON.stringify(vars.map(v => v.key))}`)

    req.continue(res => {
      if(res.statusCode >= 300) {
        emit(`[deploy-post] ${res.statusCode} ${JSON.stringify(res.body)}`)
      }
    })
  })

  // set via unfurl environment in standalone tests; a signed-out visitor can't
  // set a CI variable
  if(!STANDALONE_UNFURL && !SIGNED_OUT) {
    /*
     * This runs before the spec's own hooks, so the page is whatever the
     * previous test left behind -- and a spec that ends on a stubbed page has
     * no csrf-token meta to read (gcp_sign_in stubs Google's consent screen
     * and stops there). Posting without the token answers 422 with a Rails
     * InvalidAuthenticityToken page, which reads as an app error. Land on a
     * real page first when there is no token.
     */
    cy.document().then(doc => {
      if(!doc.querySelector('meta[name="csrf-token"]')) {
        cy.visit(`/${DASHBOARD_DEST || doc.defaultView.gon.home_project}`)
      }
    })

    cy.document().then(doc => {
      const csrf = doc.querySelector('meta[name="csrf-token"]')?.content

      const win = doc.parentView || doc.defaultView
      const endpoint = `/${DASHBOARD_DEST || win.gon.home_project}/-/variables`

      /*
       * `variables_attributes` without an `id` is a create, and the harness
       * makes one dashboard per *invocation* rather than per spec -- so the
       * second spec in a run used to fail its before-each with
       * "Variables key (UNFURL_SKIP_SAVE) has already been taken", which reads
       * like an app error and is really just this hook running twice. Read
       * what is there and update it by id.
       */
      cy.request({
        method: 'GET',
        url: endpoint,
        failOnStatusCode: false,
        headers: {
          'X-CSRF-Token': csrf,
          'Accept': 'application/json'
        }
      }).then(({body: existingBody}) => {
        const existing = (existingBody?.variables || [])
          .find(v => v.key == 'UNFURL_SKIP_SAVE' && v.environment_scope == '*')

        cy.request({
          method: 'PATCH',
          url: endpoint,
          failOnStatusCode: false,
          headers: {
            'X-CSRF-Token': csrf
          },
          body: {
            "variables_attributes": [
              {
                ...(existing ? {"id": existing.id} : {}),
                "key": "UNFURL_SKIP_SAVE",
                // Both, as prepareDataForApi does: 19.3's VariablesController
                // permits `value` and drops secret_value as an unpermitted
                // param -- the PATCH still answers 200, having stored nil, and
                // unfurl then treats the dry run as one it must not record.
                "value": "never",
                "secret_value": "never",
                "environment_scope": "*",
                "variable_type": "env_var",
                "masked": false,
                "protected": false
              }
            ]
          }
        }).then(({status, body}) => {
          // it answered 200 for the wrong reason once already
          if(status >= 300) throw new Error(`Could not set UNFURL_SKIP_SAVE: ${status} ${JSON.stringify(body)}`)
        })
      })
    })
  }

  cy.window().then(win => {
    if(DEPLOY_IMAGE) {
      win.sessionStorage['deploy-image'] = DEPLOY_IMAGE
    }
    if(DEPLOY_TAG) {
      win.sessionStorage['deploy-tag'] = DEPLOY_TAG
    }
    if(MOCK_DEPLOY) {
      win.sessionStorage['mock-deploy'] = 't'
    }
    if(DEFAULT_NAMESPACE) {
      win.sessionStorage['defaultNamespace'] = DEFAULT_NAMESPACE
    }
    if(UNFURL_VALIDATION_MODE) {
      win.sessionStorage['unfurl-validation-mode'] = UNFURL_VALIDATION_MODE
    }
    if(UNFURL_CLOUDMAP_PATH) {
      win.sessionStorage['unfurl_gui:cloudmapRepo'] = UNFURL_CLOUDMAP_PATH
    }
  })

})

afterEach(() => {
  cy.window().then(win => {
    // withStore is better, this is good enough for here because we don't know which page we're on
    // we don't want all test to fail when a suite doesn't care about frontend store
    if(win.$store) {
      cy.task(
        'writeArtifact',
        {
          artifactName: `${Cypress.currentTest.titlePath.join(' ')}.json`,
          data: JSON.stringify(win.$store.state)
        }
      )
    }
  })
})
