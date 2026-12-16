import './recreate-deployment-helpers'
import slugify from '../../packages/oc-pages/vue_shared/slugify'
const OC_URL = Cypress.env('OC_URL')
const REPOS_NAMESPACE = Cypress.env('REPOS_NAMESPACE')
const K8S_ENVIRONMENT_NAME = Cypress.env('K8S_ENVIRONMENT_NAME')
const DO_ENVIRONMENT_NAME = Cypress.env('DO_ENVIRONMENT_NAME')
const AZ_ENVIRONMENT_NAME = Cypress.env('AZ_ENVIRONMENT_NAME')
const AWS_ENVIRONMENT_NAME = Cypress.env('AWS_ENVIRONMENT_NAME')
const AWS_DNS_ZONE = Cypress.env('AWS_DNS_ZONE')
const GCP_ENVIRONMENT_NAME = Cypress.env('GCP_ENVIRONMENT_NAME')
const GCP_DNS_ZONE = Cypress.env('GCP_DNS_ZONE')
const BLUEPRINT_REVISION = Cypress.env('BLUEPRINT_REVISION')
const SIMPLE_BLUEPRINT = Cypress.env('SIMPLE_BLUEPRINT')
const BASE_TIMEOUT = Cypress.env('BASE_TIMEOUT')
const GENERATE_SUBDOMAINS = Cypress.env('GENERATE_SUBDOMAINS')
const USE_UNFURL_DNS = Cypress.env('USE_UNFURL_DNS')
const USERNAME = Cypress.env('OC_IMPERSONATE')
const TEARDOWN = Cypress.env('TEARDOWN')
const CLEAR_CACHE = Cypress.env('CLEAR_CACHE')
const DRYRUN = Cypress.env('DRYRUN')
const DASHBOARD_DEST = Cypress.env('DASHBOARD_DEST')
const PRIMARY = 1
const HIDDEN = 2

// One native click on the element as it is now. An optional requirement's
// row keeps re-rendering on the Extras tab, so cy's click, which waits for a
// stable element, times out on it.
// Connect to the resource the fixture recorded, so this asserts *what* was
// connected and not merely that something was. Which DNS provider the
// environment offers is configurable (see AWS_DNS_ZONE in
// cypress/plugins/index.js), so fall back to first-match rather than failing
// when it differs.
//
// Only visible options, and only once the recorded one has had a moment to
// appear: the connect dialog is reused, and reopened for the next requirement
// it still shows the last one's options for a moment -- the DNS zone where
// the mail server should be.
function chooseConnectOption(recorded, attempt = 1) {
  cy.document({log: false}).then($doc => {
    const visible = [...$doc.querySelectorAll('[data-testid^="resource-selection-"]')]
      .filter(el => el.offsetParent !== null)
    const testid = el => el.getAttribute('data-testid')
    const exact = recorded && visible.find(el => testid(el) == `resource-selection-${recorded}`)
    if(!exact && attempt < 20) {
      cy.wait(250, {log: false})
      chooseConnectOption(recorded, attempt + 1)
      return
    }
    expect(visible.length, 'options in the open dialog').to.be.greaterThan(0)
    if(!exact && recorded) {
      // cy.task, not cy.log: a headless run never shows cy.log, and a silent
      // fallback is how this assertion stops meaning what it looks like it means
      cy.task('log', `[connect] no resource-selection-${recorded}; connecting to the first offered`, {log: false})
    }
    const fallback = USE_UNFURL_DNS
      ? visible
      : visible.filter(el => testid(el) != 'resource-selection-dns-zone')
    // by testid, queried again: the dialog re-renders, detaching the element found here
    cy.get(`[data-testid="${testid(exact || fallback[0])}"]`).click()
  })
}

function clickNow(selector, pick = el => el) {
  cy.document({log: false}).then($doc => {
    const el = $doc.querySelector(selector)
    expect(el, selector).to.exist
    pick(el).click()
  })
}

// Polls for a selector that may never match -- a requirement can be hidden --
// re-opening the tabs it can render under, which re-render as templates are
// added: requirements, or for an optional one the lazy Extras tab
function findEventually(selector, timeout = 4000, interval = 250) {
  const tabs = ['[data-testid^=tab-requirements-]', '[data-testid^=tab-extras-]']
  function poll(deadline, attempt) {
    return cy.document({log: false}).then($doc => {
      if($doc.querySelector(selector) || Date.now() > deadline) return
      $doc.querySelectorAll(tabs[attempt % tabs.length]).forEach(el => el.click())
      return cy.wait(interval, {log: false}).then(() => poll(deadline, attempt + 1))
    })
  }
  return cy.wrap(null, {log: false}).then(() => poll(Date.now() + timeout, 0))
}

function pseudorandomPassword() {
  return (Math.sqrt(Math.random()) * 100000000).toString(36) + (Math.sqrt(Math.random()) * 100000000).toString(36)
}

console.log('[trace-load] run-recreate-deployment.js loaded')
Cypress.Commands.add('recreateDeployment', options => {
  console.log('[trace-cmd] recreateDeployment entry')
  cy.wait(5000)
  let fixture, shouldDeploy, shouldSave, title, skipTeardown, expectExisting, verificationRoutine, _env, _dnsZone, subdomain
  if (typeof options == 'string') {
    fixture = options
    shouldDeploy = true
  } else {
    fixture = options.fixture
    shouldSave = options.shouldSave ?? false
    shouldDeploy = options.shouldDeploy ?? !shouldSave
    skipTeardown = options.skipTeardown
    expectExisting = options.expectExisting || false
    subdomain = options.subdomain,
    // skip didn't seem to work here
    verificationRoutine = DRYRUN? 'skip': options.verificationRoutine

    _dnsZone = options.dnsZone
    _env = options.env
  }

  cy.fixture(fixture).then(deployment => {
    const {DefaultTemplate, DeploymentTemplate, DeploymentPath, ResourceTemplate, ResourceType} = deployment
    const dt = Object.values(DeploymentTemplate)[0]
    title = options.title || `Cy ${dt.title} ${Date.now().toString(36)}`
    dt.title = title
    dt.name = slugify(title)
    const primary = ResourceTemplate[dt.primary]

    for(const key in DefaultTemplate) {
      if(ResourceTemplate[key]) continue
      ResourceTemplate[key] = DefaultTemplate[key]
    }

    for(const key in dt.ResourceTemplate || []) {
      ResourceTemplate[key] = dt.ResourceTemplate[key]
    }


    let env = _env || Object.values(DeploymentPath)[0].environment
    let dnsZone = _dnsZone
    if(!_env) {
      const cloud = dt.cloud?.split('@')?.shift()
      if(AWS_ENVIRONMENT_NAME && cloud == 'unfurl.relationships.ConnectsTo.AWSAccount') {
        env = AWS_ENVIRONMENT_NAME
        dnsZone = AWS_DNS_ZONE
        cy.createAWSEnvironment({
          environmentName: env,
          shouldCreateExternalResource: true,
          shouldCreateDNS: !USE_UNFURL_DNS,
        })
      } else if (GCP_ENVIRONMENT_NAME && cloud == 'unfurl.relationships.ConnectsTo.GoogleCloudProject') {
        env = GCP_ENVIRONMENT_NAME
        dnsZone = GCP_DNS_ZONE
        cy.createGCPEnvironment({
          environmentName: env,
          shouldCreateExternalResource: true,
          shouldCreateDNS: !USE_UNFURL_DNS,
        })
      } else if (DO_ENVIRONMENT_NAME && cloud == 'ConnectsTo.DigitalOceanEnvironment') {
        env = DO_ENVIRONMENT_NAME
        dnsZone = AWS_DNS_ZONE // not a mistake
        cy.createDigitalOceanEnvironment({
          environmentName: env,
          shouldCreateExternalResource: true,
          shouldCreateDNS: !USE_UNFURL_DNS,
        })
      } else if(K8S_ENVIRONMENT_NAME && cloud == 'unfurl.relationships.ConnectsTo.K8sCluster') {
        env = K8S_ENVIRONMENT_NAME
        dnsZone = AWS_DNS_ZONE
        cy.createK8SEnvironment({
          environmentName: env,
          shouldCreateExternalResource: true,
          shouldCreateDNS: !USE_UNFURL_DNS,
        })
      } else if(AZ_ENVIRONMENT_NAME && cloud == 'ConnectsTo.AzureEnvironment') {
        env = AZ_ENVIRONMENT_NAME
        dnsZone = AWS_DNS_ZONE // not a mistake
        cy.createAzEnvironment({
          environmentName: env,
          shouldCreateExternalResource: true,
          shouldCreateDNS: !USE_UNFURL_DNS,
        })
      }
    }

    cy.assertNoErrors()

    if(USE_UNFURL_DNS) {
      dnsZone = `${USERNAME}.u.${USE_UNFURL_DNS}`
    }


    let projectPath = dt.projectPath
    if (REPOS_NAMESPACE) {
      projectPath = projectPath.split('/')
      projectPath = [REPOS_NAMESPACE, projectPath[projectPath.length - 1]]
      projectPath = projectPath.join('/')
    }

    if(CLEAR_CACHE) {
      cy.execLoud(`./scripts/src/clear-project-file-cache.js --project-path ${projectPath}`)
    }


    // 19.3 moved the blueprint overview off the project root onto its own
    // action, so the root now renders stock GitLab. `unfurl serve --gui` routes
    // on the same suffix, so this address works standalone too.
    cy.visit(`${OC_URL}/${projectPath.replace('simple-blueprint', SIMPLE_BLUEPRINT)}/-/overview`)

    cy.assertNoErrors()

    cy.get(`[data-testid="deploy-template-${dt.source}"]`)
    cy.wait(BASE_TIMEOUT / 2)
    cy.get(`[data-testid="deploy-template-${dt.source}"]`).click()

    // this thing is rediculous
    cy.get('[data-testid="deployment-name-input"]').focus()
    cy.get('[data-testid="deployment-name-input"]').invoke('val', '')
    cy.wait(500)
    // TODO try to make cypress less flakey without this
    cy.get('[data-testid="deployment-name-input"]').type(dt.title)
    cy.get('[data-testid="deployment-name-input"]').invoke('val', '')
    cy.wait(500)
    cy.get('[data-testid="deployment-name-input"]').type(dt.title)

    cy.get('[data-testid="deployment-environment-select"]').click()
    cy.get(`[data-testid="deployment-environment-selection-${env}"]`).click({force: true})

    cy.contains('button', 'Next').click()

    // The Next click triggers a route change to /deployment-drafts/...; without
    // this small wait the immediately-following cy.get(card-*).should('exist')
    // can fire against the *prior* page's DOM (the wizard hasn't mounted yet)
    // and cypress's retry loop fails with the misleading "expected null to exist"
    // instead of the usual "Timed out... never found it". Once the wizard mounts,
    // card-the_app is present and the rest of recreateTemplate can proceed.
    cy.wait(2000)
    cy.get('[data-testid^="card-"]').should('exist')

    if(BLUEPRINT_REVISION) {
      cy.url().then(url => cy.visit(`${url}&bprev=${BLUEPRINT_REVISION}`))
      cy.get('[data-testid^="card-"]').should('exist')
    }

    function recreateTemplate(template, variant = 0) {
      cy.task('writeArtifact', {artifactName: `trace-rt-${template?.name}-${variant}.log`, data: `recreateTemplate name=${template?.name} variant=${variant}\n`}, {log: false})
      cy.assertNoErrors()
      if(variant != HIDDEN) {
        cy.task('log', `[trace] check card-${template.name} exists`, {log: false})
        cy.get(`[data-testid^="card-${template.name}"]`).should('exist')
      }
      let inputWait = 500 // we should wait longer for the first for async components
      cy.document().then($document => {
        if (variant != HIDDEN) {
          // if (variant != PRIMARY) {
            if($document.querySelector(`[data-testid="tab-inputs-${template.name}"]`)) {
              cy.get(`[data-testid="tab-inputs-${template.name}"]`).click()
            }
          // }
          for (const property of template.properties) {
            if(property.value == null) continue
            cy.get('[data-testid="oc-inputs-form"]').should('exist')
            let value = property.value
            let name = property.name
            if(name == 'subdomain') {
              if(subdomain) {
                value = subdomain
              } else if(GENERATE_SUBDOMAINS) {
                value = subdomain = (Date.now()).toString(36) + pseudorandomPassword().slice(0, 4)
              }
            }
            else if(typeof value == 'object' && value) {
              if (typeof value.get_env == 'string') {
                const envName = value.get_env.split('__').pop()
                const envValue = Cypress.env(value.get_env) || Cypress.env(envName)
                if(envValue) {
                  value = envValue
                } else if (envName.includes('password')) {
                  value = pseudorandomPassword()
                }
                else {
                  value = envName
                }
              }
            }

            cy.wait(inputWait)
            inputWait = 100

            cy.document().then($document2 => {
              // data-input-type is the schema type, set alongside data-testid
              // in oc_inputs.vue, so this branches on widget kind without
              // depending on the component library's own classes
              const q = `[data-testid="oc-input-${template.name}-${property.name}"]`
              const el = $document2.querySelector(q)
              const inputType = el?.getAttribute('data-input-type')

              if(!el) {
                cy.log(`Could not find ${property.name} on ${template.name}`)
                cy.log(`Used selector ${q}`)
              } else if (inputType == 'enum') {
                // a native <select>, for a property with valid_values
                cy.get(q).select(String(value))
              } else if (inputType == 'boolean') {
                cy.getInputOrTextarea(q).then($input => {
                  if($input.prop('checked') != !!value) {
                    cy.getInputOrTextarea(q).click({force: true})
                  }
                })
              } else {
                cy.getInputOrTextarea(q)
                  .last()
                  .invoke('val', '')
                  .type(value)
              }
            })
          }

        }

        if(template.dependencies.length == 0) {
          cy.log(`no dependencies for ${template.name}`)
        }
        for(const dependency of template.dependencies) {
          if (!dependency.match) continue

          cy.log(`looking at child '${dependency.match}'`)
          const match = ResourceTemplate[dependency.match] || dt.ResourceTemplate[dependency.match]
          // dockerhost missing for some reason with current export?
          //expect(match).to.exist

          if(!match) {
            cy.log(`I don't see any '${dependency.match}'`)
            continue
          }

          // The page decides whether this is hidden, not the fixture: a
          // recording can predate a blueprint change. nextcloud's 2023 k8s
          // fixture marks dockerhost and its requirement hidden because the
          // blueprint declared it then; std has since dropped hosts from
          // deployment blueprints and the user picks one. With no create
          // button below it is treated as hidden, as before -- sooner when the
          // fixture expects that, since it usually still is.
          const fixtureHidden = dependency.constraint.visibility == 'hidden' || match.visibility == 'hidden'

          cy.get(`[data-testid^=tab-requirements-]`)
            .each(el => el.click())
            // .last()
            // .click() // this is a bit hacky

          let createDependencyQs = [
            `[data-testid="create-dependency-${template.name}.${dependency.name}"]`,
            `[data-testid^="create-dependency-${template.title}-"][data-testid$=".${dependency.name}"]`,
            `[data-testid^="create-dependency-${template.name.slice(0,-9)}-"][data-testid$=".${dependency.name}"]`
          ]

          createDependencyQs = createDependencyQs.join(', ')

          // the tab clicks above are only queued: checking as this loop runs sees
          // the DOM from before them, without a hidden template's requirements.
          // A host the GUI instantiates for a new template appears later still.
          findEventually(createDependencyQs, fixtureHidden ? 1500 : 4000).then(() => cy.document()).then($doc => {
            let dependencyCreate = $doc.querySelector(createDependencyQs)
            if(!dependencyCreate) {
              cy.log(fixtureHidden ? `${match.name} is hidden` : `Couldn't find create for ${template.name}.${dependency.name}, using '${createDependencyQs}' pretending hidden`)
              recreateTemplate(match, HIDDEN)
              return
            }
            if(
              dependencyCreate &&
              !dependencyCreate.offsetParent &&
              $doc.querySelector(`[data-testid=tab-extras-${template.name}]`)
            ) {
              cy.get(`[data-testid=tab-extras-${template.name}]`)
                .each(el => el.click())
              // .click() // this is even worse
            }

            // todo: use test id instead of prev
            cy.get(createDependencyQs)
              .prev()
              // GitLab 19 disables a GlButton with aria-disabled alone
              .then($button => $button.is(':disabled') || $button.attr('aria-disabled') === 'true')
              .then((disabled) => {
                // Connect where the fixture connected. A recording that created
                // its DNS zone or mail server instead still connects to the ones
                // the environment helpers set up; anything else it created, such
                // as a WebApp a cloudmap service could fill, is created again.
                const fixtureConnected = match.name.startsWith('__')
                const environmentProvided = ['dns', 'mail'].includes(dependency.name)
                if (!disabled && (fixtureConnected || environmentProvided)) {
                  clickNow(createDependencyQs, el => el.previousElementSibling)

                  // Connect to the resource the fixture recorded, so this asserts
                  // *what* was connected and not merely that something was. Which
                  // DNS provider the environment offers is configurable (see
                  // AWS_DNS_ZONE in cypress/plugins/index.js), so fall back to
                  // first-match rather than failing when it differs.
                  const recorded = match?.name?.replace(/^__/, '')
                  chooseConnectOption(recorded)

                  cy.contains('button', 'Next').click()
                } else {
                  clickNow(createDependencyQs)

                  // cy.get(`[data-testid="resource-selection-${match.type}"]`).click()
                  // cy.get('[data-testid="create-resource-template-title"]')
                  //   .invoke('val', '')
                  //   .type(match.title)
                  // cy.wait(500)
                  // TODO try to make cypress less flakey without this
                  const t = match.type.split('@').shift()
                  const selectionVariants = [
                    t,
                    t.split('.').pop(),
                  ].map(v => `[data-testid="resource-selection-${v}"]`)
                  .join(', ')
                  cy.get(selectionVariants).click()
                  cy.setResourceTemplateTitle(match.title)
                  cy.contains('button', 'Next').click()
                  if (!$document.querySelector(`[data-testid="card-${match.name}"]`)) {
                    // the page names what it creates by slugify(title), which turns
                    // the fixture's host-for-container_service into ...-service
                    const created = slugify(match.title)
                    recreateTemplate(created && created != match.name ? {...match, name: created} : match)
                  }
                }
              })
          })
        }
      })
    }

    cy.task('log', `[trace] entering recreateTemplate primary=${primary?.name}`, {log: false})
    recreateTemplate(primary, PRIMARY)
    cy.task('log', `[trace] returned from recreateTemplate primary`, {log: false})

    cy.assertNoErrors()
    cy.task('log', `[trace] post-recreate assertNoErrors passed`, {log: false})

    console.log(options)

    // hack for azure credentials
    if(env == AZ_ENVIRONMENT_NAME) {
      cy.get('[data-testid^="tab-credentials"]').each($el => {
        cy.wrap($el).click()
        cy.wait(200)
      })

      cy.get('[data-testid$="admin_password"]').each($el => {
        cy.wrap($el).type(pseudorandomPassword() + 'aA1')
        cy.wait(200)
      })
    }

    if(typeof options.afterRecreateDeployment == 'function') options.afterRecreateDeployment()
    if(typeof options.patchAssertions == 'function') {
      // not sure why pathame never matches
      // cy.intercept({method: 'POST', pathname: '**/create-ensemble'}, options.patchAssertions)
      cy.intercept({method: 'POST', times: 1}, options.patchAssertions)
    }

    // formily oninput bug: blur the field last typed into. Not `input:first`: when the last card
    // handled was left on its Extras tab, no card shows an Inputs tab and the page has no input
    cy.document().then(doc => doc.activeElement?.blur?.())
    cy.wait(BASE_TIMEOUT / 50)

    if(shouldDeploy) {
      cy.whenUnfurlGUI(() => {
        cy.get('[data-testid="deploy-button"]:not([disabled])').click({force: true})
        cy.assertNoErrors()
        // Same race as after the Next click earlier: deploy triggers a route
        // change to /-/deployments/..., and a `should()` chain fired against
        // a mid-navigation cy.url() yields a null subject and a misleading
        // chai error. A small explicit wait lets the URL settle.
        cy.wait(2000)
        cy.url({timeout: BASE_TIMEOUT * 10}).should('not.include', 'deployment-drafts')
        cy.wait(BASE_TIMEOUT)
        // TODO figure out how to chain this?


        cy.withStore((store) => {
          cy.task('log', `[trace] inside withStore, checking deployment`, {log: false})
          const deployment = store.getters.getDeployment
          cy.task('log', `[trace] deployment=${deployment ? deployment.name : String(deployment)}`, {log: false})
          expect(deployment).to.exist
          const deploymentDir = store.getters.lookupDeployPath(deployment.name, deployment._environment)?.name
          cy.task('log', `[trace] deploymentDir=${deploymentDir}`, {log: false})
          expect(deploymentDir).to.exist

          cy.execLoud(`./testing-shared/run-unfurl.sh deploy --dryrun --use-environment ${deployment._environment} --approve --jobexitcode error ${deploymentDir}`, {
            timeout: BASE_TIMEOUT * 100,  // unfurl isn't known to hang, so we can wait a long time
            failOnNonZeroExit: false, // we'll fail later when we check the status - this is better for the log
            env: {RUN_UNFURL_LOG_NAME: `${Cypress.spec.name}-${deployment.name}`},
          })
        })
        // The deploy CLI writes lastJob to ensemble.yaml without committing.
        // Server-side, /branches now reports `<sha>-dirty` and the rust proxy
        // bypasses its cache for `-dirty`-suffixed latest_commit values, so a
        // plain reload picks up the post-deploy state without any cache POST.
        cy.reload()
        // withStore waits for the environments; the deployment fills in after
        cy.withStore()
        cy.waitUntil(() => cy.window().then(win => !!win.$store.getters.getDeployment), {timeout: BASE_TIMEOUT * 2, interval: 500})
        cy.withStore((store) => {
          const deployment = store.getters.getDeployment
          expect(deployment.status).to.equal(1)
        })

      })
      cy.whenGitlab(() => {
        if(DRYRUN) {
          // The toggle by testid, not the deploy button's next sibling: the
          // disclosure dropdown puts a real button inside its wrapper, so
          // clicking the wrapper no longer opens the menu.
          cy.get('[data-testid="deploy-options"] [data-testid="base-dropdown-toggle"]').click()
          // By testid, not by label text: the label's text sits behind
          // `v-if="userCanEdit"`, and a user deploying somebody else's blueprint
          // cannot edit it, so on the fork the label renders empty.
          cy.get('[data-testid="toggle-dry-run"]').check({force: true})
        }

        // cy.get('[data-testid="deploy-button"]:not([disabled])').click({position: 'bottomLeft'})
        // doesn't work reliably in CI
        // popover tooltip may partially cover when deplying DRYRUN
        cy.get('[data-testid="deploy-button"]:not([disabled])').click({force: true})

        cy.assertNoErrors()
        cy.url({timeout: BASE_TIMEOUT * 10}).should('include', dt.name)

        cy.wait(BASE_TIMEOUT)
        cy.withJob((job) => {
          cy.expectSuccessfulJob(job)
        })
        cy.assertDeploymentRunning(dt.title)
        if(!DRYRUN) {
          cy.verifyDeployment({deployment, env, dnsZone, sub: subdomain, expectExisting, verificationRoutine}, options.verificationArgs || {})
        }
        if(TEARDOWN && !skipTeardown && !DRYRUN) {
          cy.undeploy(dt.title)
        }
      })
    } else if(shouldSave) {
      cy.get('[data-testid="save-draft-btn"]').click()
      cy.wait(BASE_TIMEOUT / 2)
      // a user who can't push to the default branch saves to a branch and is taken to its merge request,
      // GitLab's page, with no dashboard store to check
      cy.url().then(url => { if(!url.includes('/-/merge_requests/')) cy.assertNoErrors() })
    }
  })
})

