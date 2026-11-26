# Test status

Which suites are known to pass where. **Only cells with a date were observed;
`unknown` means nobody has run it in that environment, not that it fails.**
Update the cell and its date whenever you run something.

Columns:

- **type** — what the spec drives. Everything reaching `recreateDeployment`
  supports both, since `run-recreate-deployment.js` branches on `DRYRUN` in
  both directions; a `?` marks a guess nobody has confirmed. Empty means the
  spec drives no deployment at all.
- **standalone** — `unfurl serve --gui`, no GitLab. `CI` means
  `.github/workflows/build_test_release.yml` runs it on every PR, so it needs
  no dated observation.
- **gdk** — Unfurl Cloud 19.3 at gdk.test. Start the server *outside* this
  checkout; see "Running against Unfurl Cloud" in the README.
- **staging** — nothing has ever been recorded here.

`blocked` means the spec ran and the failure was the instance, not the code --
something it needs is not seeded or configured there, so the cell says nothing
about whether the spec works. `skip` means `SPEC_SKIP_GLOBS` drops it by
default (`*container-webapp* *nestedcloud* *draft*`) — it is excluded, not
merely unrun. `n/a` for standalone means the spec needs a GitLab instance and
cannot run against `unfurl serve --gui`. `n/a` for gdk covers two different
things: the four `00_visitor` fixture rows mount a page out of
`dist/fixtures/`, whose bundle is an absolute `/fixtures/js/*.js` that only
the standalone server serves -- so `visitBuiltPage` gets its stubbed document
and no application -- while `yarn test:ufsv-patch` targets no GitLab instance
at all.

| Spec                                                        | type | standalone | gdk | staging |
|-------------------------------------------------------------|------|------------|-----|---------|
| `00_visitor/crawl_blueprints.cy.js`                         |  | unknown | unknown | unknown |
| `00_visitor/dev_settings.cy.js`                             |  | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | n/a | unknown |
| `00_visitor/fork_inputs.cy.js`                              |  | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | n/a | unknown |
| `00_visitor/form_fixture.cy.js`                             |  | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | n/a | unknown |
| `00_visitor/gallery.cy.js`                                  |  | pass 2026-11-25 (latest with the built-in cloudmap types in the fixture) | n/a | unknown |
| `00_visitor/light_mode.cy.js`                               |  | pass 2026-11-25 (latest with the built-in cloudmap types in the fixture) | pass 2026-09-15 | unknown |
| `00_visitor/mobile_layout.cy.js`                            |  | pass 2026-11-25 (latest with the built-in cloudmap types in the fixture) | pass 2026-11-21 | unknown |
| `00_visitor/route_smoke.cy.js`                              |  | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | pass 2026-09-15 | unknown |
| `00_visitor/visit_cloudchart.cy.js`                         |  | pass 2026-11-26 (latest 11/11 with Tab completion, field comparisons, recent searches; one run before failed on a stale recent-label assertion, fixed) | pass 2026-09-15 | unknown |
| `01_environments/a10.cy.js`                                 |  | n/a | failed 2026-09-15 | unknown |
| `01_environments/aws.cy.js`                                 |  | n/a | pass 2026-09-17 | unknown |
| `01_environments/aws_role_arn.cy.js`                        |  | n/a | pass 2026-09-15 | unknown |
| `01_environments/create_dashboard.cy.js`                    |  | n/a | n/a | unknown |
| `01_environments/digitalocean.cy.js`                        |  | n/a | pass 2026-09-15 | unknown |
| `01_environments/gcp.cy.js`                                 |  | n/a | pass 2026-09-15 | unknown |
| `01_environments/gcp_sign_in.cy.js`                         | deploy? | n/a | pass 2026-09-15 | unknown |
| `01_environments/generic.cy.js`                             |  | n/a | pass 2026-09-16 | unknown |
| `01_environments/github_token.cy.js`                        |  | n/a | failed 2026-09-15 | unknown |
| `01_environments/repeated_save.cy.js`                       |  | n/a | pass 2026-09-16 | unknown |
| `blueprints/aws__baserow__baserow.cy.js`                    | dryrun, deploy | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | n/a | unknown |
| `blueprints/aws__container-webapp__container-webapp.cy.js`  | dryrun, deploy | skip | skip | unknown |
| `blueprints/aws__container-webapp__dockerhub.cy.js`         | dryrun, deploy | skip | skip | unknown |
| `blueprints/aws__mediawiki__mariadb.cy.js`                  | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/aws__minecraft__minecraft.cy.js`                | dryrun, deploy | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | pass 2026-09-15 | unknown |
| `blueprints/aws__nestedcloud__nestedcloud.cy.js`            | dryrun, deploy | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | unknown | unknown |
| `blueprints/aws__nextcloud__floatingip.cy.js`               | dryrun, deploy | pass 2026-11-20 | pass 2026-11-22 | unknown |
| `blueprints/aws__nextcloud__memorydb.cy.js`                 | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/aws__nextcloud__postgres.cy.js`                 | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/aws__nextcloud__sh.cy.js`                       | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/aws__nextcloud__volume.cy.js`                   | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/aws__wordpress__mysql.cy.js`                    | dryrun, deploy | unknown | pass 2026-11-22 | unknown |
| `blueprints/aws__wordpress__sh.cy.js`                       | dryrun, deploy | unknown | pass 2026-11-22 | unknown |
| `blueprints/az__container-webapp__container-webapp.cy.js`   | dryrun, deploy | skip | skip | unknown |
| `blueprints/az__nestedcloud__nestedcloud.cy.js`             | dryrun, deploy | skip | skip | unknown |
| `blueprints/az__nextcloud__nextcloud.cy.js`                 | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/az__nextcloud__sh.cy.js`                        | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/do__nestedcloud__nestedcloud.cy.js`             | dryrun, deploy | skip | skip | unknown |
| `blueprints/do__nextcloud__mail.cy.js`                      | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/gcp__baserow__sh.cy.js`                         | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__cachet__cachet.cy.js`                      | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/gcp__container-webapp__container-webapp.cy.js`  | dryrun, deploy | skip | skip | unknown |
| `blueprints/gcp__cronicle__cronicle.cy.js`                  | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__discourse__discourse.cy.js`                | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__etherpad__etherpad.cy.js`                  | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__ghost__ghost.cy.js`                        | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__mediawiki__mariadb.cy.js`                  | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__memos__memos.cy.js`                        | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__minecraft__minecraft.cy.js`                | dryrun, deploy | unknown | unknown | unknown |
| `blueprints/gcp__nestedcloud__nestedcloud.cy.js`            | dryrun, deploy | skip, pass 2026-11-20 | skip | unknown |
| `blueprints/gcp__nextcloud__fullsh.cy.js`                   | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/gcp__nextcloud__memorystore.cy.js`              | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/gcp__nextcloud__postgres.cy.js`                 | dryrun, deploy | pass 2026-11-20 | unknown | unknown |
| `blueprints/gcp__nextcloud__volume.cy.js`                   | dryrun, deploy | unknown | pass 2026-11-22 | unknown |
| `blueprints/gcp__openvscode-server__openvscode-server.cy.js`| dryrun, deploy | unknown | unknown | unknown |
| `blueprints/k8s__container-webapp5__container-webapp.cy.js` | dryrun, deploy | skip | skip | unknown |
| `blueprints/k8s__ghost__ghost.cy.js`                        | dryrun, deploy | unknown | pass 2026-11-22 (dryrun, unfurl 49f78b87) | unknown |
| `blueprints/k8s__wordpress__wordpress.cy.js`                | dryrun, deploy | unknown | pass 2026-11-22 (dryrun, unfurl 6ee21805) | unknown |
| `deployments/blueprint-deployment-count.cy.js`              | dryrun | n/a | pass 2026-11-21 | unknown |
| `deployments/clone-draft.cy.js`                             | dryrun, deploy | skip, failed 2026-11-19 | pass 2026-11-21 (dryrun) | unknown |
| `deployments/cloudmap-connect.cy.js`                        | dryrun | pass 2026-11-25 (latest with the built-in cloudmap types in the fixture) | pass 2026-11-19 | unknown |
| `deployments/drafts.cy.js`                                  | dryrun, deploy | pass 2026-11-21 | skip | unknown |
| `deployments/index-table-actions.cy.js`                     | dryrun | n/a | pass 2026-09-16 | unknown |
| `deployments/k8s-secondary-provider.cy.js`                  | dryrun, deploy | unknown | pass 2026-11-22 (dryrun, unfurl 245d61a5: k8s host now dry-run) | unknown |
| `deployments/multiple-workflows.cy.js`                      | dryrun, deploy | pass 2026-11-22 (needs unfurl aa2c4a38) | failed 2026-11-22: first deploy refused as a stale write (deferred) | unknown |
| `deployments/nested-tabs.cy.js`                             | dryrun, deploy | pass 2026-11-21 | unknown | unknown |
| `deployments/node-filter.cy.js`                             | dryrun, deploy | pass 2026-11-21 | unknown | unknown |
| `deployments/shared-dashboard.cy.js`                        | dryrun, deploy | n/a | pass 2026-11-20 | unknown |
| `deployments/shared-redis.cy.js`                            | dryrun, deploy | n/a | pass 2026-11-22 | unknown |
| `deployments/shared-volume-aws.cy.js`                       | dryrun, deploy | n/a | pass 2026-11-22 (dryrun) | unknown |
| `deployments/shared-volume-gcp.cy.js`                       | dryrun, deploy | n/a | pass 2026-11-20 | unknown |
| `deployments/smorgasbord.cy.js`                             |  | pass 2026-11-25 (full gate; requirement candidates from a cloudmap types query) | pass 2026-11-19 | unknown |
| `yarn test:ufsv-patch`                                      | dryrun | unknown | n/a | n/a |

## Provenance of the dated cells

- **gdk, 2026-11-21** -- with `DEPLOY_IMAGE=unfurl:local-dev` at unfurl 1.3.0
  (pretend version; std `main` requires it) and gdk resolving onecommons
  packages to `#main`. Load on the machine swung between 12 and 40, and
  several failures were GitLab timing out rather than the spec.

  - `shared-volume-aws`: every deploy job succeeds, the volume and its
    attachment included. Test 1 passed once (02:06 UTC); the later runs
    failed on a DNS dialog that closed without its field while GitLab's
    environments API errored, and on a deployments page that never loaded.
  - `mobile_layout` passes once it creates its environment with
    `createGCPEnvironment` on gdk (the fork's card markup differed too).
  - `clone-draft`: the Azure provider dialog never opened -- its `?provider`
    visit was commented out -- and the `ARM_*`/`AZURE_*` values were unset.
    Test 2 then hit a stale-base 409 from test 1's teardown commit; test 1
    now waits for that job. Both pass (dryrun, late 2026-11-21). One earlier
    failure was gitlab-http-router restarting mid-deploy, not the spec.
  - `shared-volume-aws` passes (dryrun, late 2026-11-21) once the environment
    page disables "Add External Resource" while `freshState` runs: a refresh
    still in flight wiped the resource just added, and on gdk reset the
    dialog's tabs under the click.
  - `k8s-secondary-provider` (2026-11-22): test 1 passes since the
    unsaved-changes guard fix. Test 2's 2023 fixture marks the k8s
    `dockerhost` hidden; today the page offers a choice of host, so the
    recreate helper now lets the page decide what is hidden. The deploy then
    runs, but the dry-run job does only DNS and Cloud SQL: the k8s host's
    configure is planned ("render waiting for dependents") but needs the
    database's address, which a dry run never produces, so unfurl drops it
    without reporting it (summary: 0 blocked, 0 skipped) and the app and
    container go with it. The skip was unfurl's
    DslMethodConfigurator.can_dry_run answering before the method ran
    (fixed in unfurl 245d61a5): with that image the job dry-runs the host
    (kompose convert, waiting for the Cloud SQL address from its
    dryrun_outputs) and the Ingress, Service and Deployment it generates. Passes 2/2
    since (one earlier run failed in `withJob`, the dashboard never showing
    the job; not reproduced, cause unknown).
  - `drafts` (standalone): passes with `setResourceTemplateTitle` (a title
    typed before the dialog's default arrived was appended to it) and two
    selectors updated for the GUI's `host-for-<service>` templates and type
    names without `unfurl.nodes.`.

- **standalone and gdk, 2026-11-19/20** -- the Connect and cloudmap work.
  - `aws__nestedcloud__nestedcloud` and `cloudmap-connect` pass standalone
    without redis, and with `CACHE_REDIS_URL` once unfurl `9cf3fdc1` (a
    pickled LocalEnv) and `c39af9cf` (a 409 on `create_ensemble` against a
    dirty tree) are in. CI runs them from `a8ee4ba0`, so its unfurl image needs
    both.
  - The gcp specs that deploy pass once unfurl skips the provider check in a
    dry run (unfurl `4740486f`) and
    `run-unfurl.sh` supplies a placeholder `UNFURL_PROJECT_TOKEN` (`106de8e3`):
    the test's service-account key is not a real one.
  - `shared-dashboard` passes on gdk only with `DEPLOY_IMAGE` set to an image
    with unfurl `4740486f` or later (see CLAUDE.md, "Choosing the unfurl a
    deploy job runs"). gdk's default `ghcr.io/onecommons/unfurl:local-cloud-endpoint`
    still checks the GCP key in a dry run, so the deploy job fails on it.
  - On gdk, `smorgasbord` needed `selectFile` for the GCP key (Cypress 15's
    `cy.fixture` with an encoding yields the JSON as a string) and
    `cloudmap-connect` needed `onecommons/blueprints/nestedcloud` and
    `discourse` pushed there; gdk's `onecommons/cloudmap` holds the fixture
    cloudmap.

- **standalone, 2026-11-19** -- three skipped specs, run with
  `SPEC_SKIP_GLOBS='*container-webapp*'` against `unfurl serve --gui` on
  `vue3`, with and without the `/types` fixes of that day. Each failed at the
  same step both ways.

  - `aws__nestedcloud__nestedcloud` failed for three reasons, all since
    fixed: the old-format public cloudmap gave no types (the test server now
    reads `testing-shared/fixtures/cloudmap.yaml`); the blueprint imported the
    obsolete `unfurl-types` (unfurl.cloud `onecommons/testing/nestedcloud`
    `b71dc58` imports `std`); and `recreateDeployment` checked for a hidden
    host's create button before the GUI had added the host. `az__` and `do__`
    still fail earlier, waiting for a `Create New Environment` button, as
    `clone-draft` does.
  - `drafts` never renders `card-self-hosted-mariadb`.
  - `clone-draft` times out on both tests waiting for a
    `Create New Environment` button. That button exists only on Unfurl Cloud:
    the spec deploys `az__nextcloud__sh`, and `createAzEnvironment` has no
    standalone branch. Running it standalone needs what DigitalOcean got
    (2026-11-21): a `STANDALONE_UNFURL` branch in `create-az-environment.js`
    that runs `ufhome-add-environment.sh`, a usable
    `testing-shared/fixtures/environments/azure.yaml` (today it misspells
    `AZURE_CLIENT_D`, has no values, and names unfurl's `ConnectsTo.Azure`
    where the GUI likely wants std's `ConnectsTo.AzureEnvironment` from
    `azure/compute.yaml`), and `dashboardPath()` in place of the spec's
    `/${DASHBOARD_DEST}/...` paths.

  No cause was established for `drafts`.

- **gdk, 2026-09-16** -- re-ran minecraft, `route_smoke`, `light_mode`,
  `visit_cloudchart` and `smorgasbord` against a rebuilt unfurl-server carrying
  the queue fix: 17 pass, 2 pending, 0 fail. A first attempt without minecraft
  cost four `.oc-table-row` timeouts -- the ordering rule below is load-bearing
  per invocation, because each one signs up a new user whose dashboard is empty.

- **gdk, 2026-09-15** — the CI gate specs against gdk.test through the rust
  proxy with redis. Two ordering facts, both learned the hard way:

  - **Put a deploying spec first.** Unfurl Cloud's dashboard is built from its own
    `unfurl_dashboard` template and starts empty, and `home.vue` only renders
    its table when `totalDeploymentsCount > 0`, so `route_smoke` and
    `light_mode` find no `.oc-table-row` until something has deployed. Running
    `aws__minecraft__minecraft` ahead of them turns three 30s timeouts into
    three passes. Standalone never hits this: its `v2.tgz` fixture dashboard
    ships with deployments.
  - **Specs can share an invocation now.** They could not before: the
    `UNFURL_SKIP_SAVE` before-each sent `variables_attributes` with no `id`,
    which GitLab treats as a create, so spec 2 died with "has already been
    taken". It now reads the variable and updates it by id.

- **gdk, 2026-09-15** — `aws__minecraft__minecraft` was 4 pass / 2 fail until
  the deploy-trigger race was fixed, then 3 / 3. The two failures were not
  flake: `triggerSave()` resolves when the proxy *queues* a write (2-4ms), not
  when it commits (~3s later), and the pipeline GitLab then creates pins the
  SHA the branch had at creation time -- so the job checked out a commit
  predating the deployment and died on `Can't find an Unfurl ensemble or
  project in folder`. Waiting in the runner could not have helped. Fixed by
  `awaitQueuedWrite()` before `triggerAtomicDeployment`; the proxy was already
  answering 503 + Retry-After and nothing on the client was retrying.

- **gdk, 2026-09-15** — `route_smoke` and `light_mode` went green once three
  separate defects were fixed; each was hiding the next, which is why the cells
  read `failed` for most of the day:

  1. **`yourDeployments` wrote to store objects** (`project_overview/store/
     modules/project.js`). `store/index.js:33` is `strict: development`, so
     Unfurl Cloud's dev build throws out of the getter while our production
     build does not -- the page landmark rendered and the body did not. Fixed
     by spreading into copies.
  2. **The cells dereferenced an undefined `deploymentItem` during render.**
     `deploymentItemDirect` returns undefined until `populateDeploymentItems`
     has run, which happens after a jobs fetch; `no-router` (which the project
     overview passes and the dashboard does not) sends `resource-cell` down the
     `deploymentItem.viewableLink` branch. The resulting TypeError killed the
     renderer, destroying its own evidence -- it is neither a recursion nor an
     OOM, though it imitates both. Fixed with optional chaining in the three
     render-path cells.
  3. **`be.visible` does not scroll** and reports content clipped by a
     scrollable ancestor as hidden. Unfurl Cloud's nav, breadcrumb and welcome
     banner put the blueprint's deploy buttons at y=985 in an 800px viewport,
     so a correctly rendered page failed. Fixed with `.first().scrollIntoView()`
     in both specs. Standalone has less chrome and never hit it.

- **gdk, 2026-09-15** — the `01_environments` specs, each run alone.
  `aws_role_arn` passes 3/3. `aws` and `gcp` pass their environment-creation
  halves and fail their overview halves, which visit
  `onecommons/testing/simple-blueprint` -- that blueprint imports the obsolete
  `onecommons/unfurl-types`, so its export 500s with a `FatalToscaImportError`
  and the page renders no template rows. It is a stale fixture, not a seeding
  gap: unfurl-types is not coming back (Adam, 2026-09-15).

  **Both now pass, and neither needed anything seeded.** `SIMPLE_BLUEPRINT` is
  configurable, so pointing it at a blueprint that is not stale is enough:

      SIMPLE_BLUEPRINT=minecraft

  whose overview renders all five cloud rows. **Set it for `aws` and `gcp` or
  they fail on the default blueprint.** Two spec defects surfaced behind it,
  both of which had been masked by the pushed `--dashboard` fixture:

  - `cy.contains('button', ENVIRONMENT_NAME).should('be.visible')` -- the only
    button carrying the name is the entry in the environment dropdown, a closed
    menu, so this asserted that a correctly hidden menu item was showing. Both
    specs now assert `[data-testid="deployment-environment-selection-<name>"]`
    exists, which is the durable outcome and uses a testid rather than the
    `.dropdown-toggle.btn-default` the file's own TODO complains about.
  - `create-gcp-environment.js`'s `cy.contains('Google Cloud Platform')` ran
    after a save that lands back on the long blueprint overview, where the text
    sits below the fold -- the same clipped-by-a-scrollable-ancestor rule as
    `route_smoke`. Fixed with `.scrollIntoView()`.

  `create_dashboard` and `a10` 403d on `/projects/new` until Adam made the
  signup controller honour `oc_interface` (option c, committed and live
  2026-09-16): an explicit `develop` now clears the external default, while a
  client that omits the field is unaffected. With `EXTERNAL=0` the harness sends
  `develop` and the user can create projects. Verified end to end -- the first
  real signup through it.

  **`create_dashboard` then fails because it cannot run on this path at all.**
  `The form contains the following error: Path has already been taken` -- it
  asks for a *second dashboard for the same user*. The signup controller
  enqueues `CreateDashboardProjectWorker`, so the user already has
  `<user>/dashboard`, and the spec's project name must be exactly `dashboard`
  because oc-pages resolves a dashboard by convention rather than by id.

  **Unfurl Cloud has always created a dashboard at signup, for every user**
  (Adam, 2026-09-16) -- so this is not a premise that went stale. The spec can
  only ever have worked on the **admin path**, where `create-user.js` creates no
  dashboard unless `--dashboard` is passed. That matches the 2026-09-10 runs,
  which used `OC_USERNAME=root`. It is written for the
  **built-in `root` admin**, the one account that starts without a dashboard --
  every other user gets one at signup. Hence `n/a`: skipped by decision (Adam,
  2026-09-16), not broken. It also stalls on the admin path today, because
  `waitForDashboardRepo` waits for a dashboard that path never creates.

  The original 403 analysis, kept because it explains the mechanism: Unfurl Cloud sets `user_default_external`, and
  `user.rb:3211` forces `projects_limit: 0` on any external user, so a signup
  user cannot create GitLab projects. `EXTERNAL=0` reaches Cypress but never
  reaches GitLab, because `--external` is only passed on the admin
  `POST /admin/users` path. Those two specs can therefore only pass as an
  admin -- and an admin is not the user the product has, so a green cell from
  that path would be worth little. The admin path also stalls now: it creates
  no dashboard, and `waitForDashboardRepo` waits for one.

  `digitalocean` now passes, after **two product bugs and a defaulted
  variable** -- each of which hid the next:

  1. **No DigitalOcean provider was created at all.**
     `environment-creation-dialog.vue`'s `PROVIDER_TEMPLATE_AT_CREATION` listed
     only Kubernetes, GCP and AWS, so selecting Digital Ocean (or Azure) wrote
     no `primary_provider` and the environment got the generic
     `_default_provider` (`ComputeMachines`, whose only input is `credential`).
     DO and Azure belong with K8s -- their type is all the template needs, the
     credentials being ordinary formily inputs -- so they were added to it.
  2. **The inputs form was gated on values rather than on the schema.**
     `oc_inputs.vue` rendered only `v-if="card.properties?.length"`, but
     `getMainInputs()` builds its fields from `schemaFields`; `card.properties`
     only supplies *values*. A provider that was just created has none, so the
     form was hidden -- an `Inputs 4` tab over an empty body (Adam's
     screenshot). This affects Azure and K8s equally, and is **not** a Vue 3
     regression: the previous `!card.properties.length == 0` means the same
     thing. It stayed invisible while the harness pushed the standalone
     `--dashboard` fixture, whose providers already had values.
  3. `DIGITALOCEAN_TOKEN` had no fallback here, unlike `environments.js`, so an
     unset variable surfaced as `cy.type() ... You passed in: undefined` several
     steps after the real cause. Defaulted.

  Fixing (1) then exposed a fourth thing, reported by Adam from the UI and
  invisible to this spec: creating a DigitalOcean environment threw up an
  **empty dialog** first. The dialog redirects to a bare `?provider`, which
  opens the generic provider modal -- and that modal exists to collect inputs
  *before* there is a template to write, so once the template is written at
  creation it has nothing to show. It now redirects without `?provider` when it
  created the template and no extra instances, which sends the user straight to
  the environment page where the Edit button holds those fields. Kubernetes
  still opens it: it creates a `k8sDefaultIngressController` alongside, which
  the modal is how you configure. **Note the spec could not have caught this** --
  `create-digitalocean-environment.js` navigates to `?provider` itself, so it
  never sees the post-creation redirect.

- **gdk, 2026-09-15** — `github_token` had never been run anywhere. It failed
  first on `[data-qa-selector="personal_access_token_field"]`, another casualty
  of GitLab 19 dropping those hooks product-wide -- `import/github/new.html.haml`
  now renders `data-testid="personal-access-token-field"` (underscores to
  hyphens), and the authenticate button likewise. `support/github.js` accepts
  both spellings now, since gdk-ee is still 15.11.

  With the selector fixed it reaches the field and fails on an unset
  `GITHUB_ACCESS_TOKEN`. **Not defaulted, deliberately**: the spec's whole
  purpose is authenticating against GitHub, and its helper asserts nothing
  afterwards, so a placeholder would make it pass while testing nothing. It
  needs a real token to mean anything. (The PAT embedded in this checkout's
  `github` remote is flagged for rotation and must not be used for this.)

- **gdk, 2026-09-16** — `a10` gets past the 403 now that signup honours
  `oc_interface`, and past its three dead `data-qa-selector` hooks
  (`gitlab_import_button` -> `gitlab-import-button`, `project_name_field` ->
  `project-name`, `import_project_button` -> `import-project-button`; the spec
  accepts both spellings since gdk-ee is still 15.11). It now stops because the
  **`gitlab_project` import source is disabled on the instance**:
  `_import_project_pane.html.haml` guards that button with
  `- if gitlab_project_import_enabled?`, so it is not rendered at all rather
  than renamed. Needs `gitlab_project` added to the instance's import sources --
  instance configuration, like `UNFURL_CLOUDMAP_JSON` was.

- **gdk, 2026-09-17** — `aws` is 3/3, and `create-kubernetes-environment`'s CI
  variable block works again. Three things that cost time, in the order they
  bite:

  **`--namespace` is per spec, and there is no value that suits all of them.**
  It decides where a spec looks for its blueprint, and the two seeded groups
  hold different ones: `onecommons/blueprints` has `minecraft` and nothing
  else, while `simple-blueprint` is under `onecommons/testing`. So the `...
  env from the overview page` tests in `aws` and `gcp` need `--namespace
  onecommons/testing` -- the README's `onecommons/blueprints` 404s the visit
  and makes them look broken -- and anything on the minecraft fixture,
  `index-table-actions` included, needs `onecommons/blueprints`. Both failures
  are a `cy.visit` of a project that is not there, which reads as a spec fault
  and is not one.

  **2026-11-22:** the wordpress blueprint (from
  `~/_dev/onecommons/repos/onecommons/blueprints/wordpress`, 424ca9c) is now on
  gdk.test. Both aws wordpress specs pass; k8s__wordpress fails waiting for
  `card-host-for-container_service`. `multiple-workflows` first failed on both
  targets: it deployed without dry-run, and went back before a deploy had
  finished. Fixed in the spec; standalone now runs both dry-run deploys itself
  in parallel and passes (with unfurl aa2c4a38, the readonly-manifest save
  fix). On gdk the first draft's deploy is refused as a stale write (409
  "stale queueid": its base predates the second draft's save).

  Later on 2026-11-22 the k8s__wordpress GUI part passed once the recreate
  helper followed the page's slugify(title) name for the host it creates
  (host-for-container_service -> host-for-container-service). The deploy job
  (unfurl 245d61a5, which now dry-runs the k8s host) is then blocked:
  unfurl_dns_zone's record needs the host's Ingress load-balancer IP, the host
  requires the zone first, and a dry run never produces the IP. Fixed in unfurl
  7b9ba9bd (reading `.instances` of an undeployed node is a live dependency,
  so the host goes first) and 6ee21805 (Kompose gives each dry-run Ingress a
  placeholder IP, 192.0.2.1): with that image the job runs 18 tasks, 0 blocked,
  and the spec passes. (One earlier run on 5098c172 exited 1 with cypress
  reporting 1 passing, 0 failing; not seen again.)

- **gdk, 2026-11-22: `k8s__ghost__ghost`** passes as a dry run on unfurl
  49f78b87 (pipeline 876: dockerhost, its Ingress/Deployment/Service/PVC,
  then unfurl_dns_zone; 11 tasks, 0 blocked). gdk had no
  `onecommons/blueprints/ghost`, and GitLab 19 will not create one: since 18.2
  a new path is checked against the organization's user aliases, and the
  built-in Ghost user holds `ghost`. It was created as `ghost-tmp` and its
  path, project namespace and route set to `ghost` in the database; gitlab.com's
  copy predates the check. Pushed from
  `onecommons/repos/onecommons/blueprints/ghost` at 76e30bbe.

  **Before that, `k8s__wordpress__wordpress` could not pass on this instance** and the spec is
  not at fault: `onecommons/blueprints` has only `minecraft` seeded, and there
  is no wordpress blueprint anywhere. It is the only k8s fixture, so nothing
  exercises `createK8SEnvironment` end to end here. Everything before the
  blueprint visit does run, which is how the CI variable block was verified.

  **`K8S_CONTEXT` and `K8S_CLUSTER_NAME` type into inputs the provider form
  does not render.** These inputs are not GitLab's: they come from the TOSCA
  type's inputsSchema, served by unfurl's export, and the type lives in
  `unfurl/tosca_plugins/k8s.yaml`. The form rendered `api_server`, `token`,
  `namespace`, `cluster_ca_certificate`, `insecure` and `expires_at` -- no
  `context`, no `name`. `context` *is* defined on the type, so something
  decides which properties surface and `user_settable` is not it; that is
  unestablished. Both vars are `if(VAR)` gated, so they only bite when set,
  and then the spec fails looking for an input that was never there.

  **`addK8sAnnotations` was stale three ways**, each hidden behind the last:
  the testids gained a `.$additionalProperties` segment, so
  `[data-testid$="-annotations-add"]` matched nothing; the inputs sit behind a
  tab; and the KUBECONFIG block above leaves the Variables tab showing, while
  the cards are on Resources. The card's header is a *toggle*, so expanding it
  unconditionally shuts one that was already open -- check the tab's
  visibility first. Doing that instead removed every `{force: true}` the
  earlier attempts had accumulated: the "covered by another element" errors
  were all the card being shut, not a layout overlap. Verified with
  `K8S_ANNOTATIONS="a=1, b=2"`.

- **gdk, 2026-09-15** — `generic` alone, before the above was understood.
- **gdk, 2026-09-14** — `gcp_sign_in` was 2/3; not investigated.

## Gaps this table makes visible

- **staging has no evidence at all** — every cell in that column is a claim
  nobody has checked.

- **No spec anywhere is confirmed to have run as `deploy` rather than
  `dryrun`.** The type column says what is supported, not what was exercised.

- **`yarn test:ufsv-patch` runs nowhere automatically** —
  `build_test_release.yml` carries `# TODO add back ufsv-patch -- --runInBand`.

- **`blueprints/aws__baserow__baserow` is out of scope on gdk, by decision.**
  It is in the PR gate standalone, but `onecommons/blueprints` there holds only
  `minecraft` and baserow will not be seeded (Adam, 2026-09-15) -- hence `n/a`
  rather than `unknown`. The repository exists and is clonable at unfurl.cloud;
  that has no bearing on what gdk serves.

- **Standalone CI cannot see a whole class of bug.** `store/index.js:33` is
  `strict: development`, so vuex strict is on in Unfurl Cloud's build and off in
  our production one: a getter that mutates store state passes standalone and
  throws there. That is how the `yourDeployments` defect survived. Either build
  the standalone gate with strict on, or accept that Unfurl Cloud is the only
  place this class surfaces -- and that it surfaces only in states the specs
  reach late, since it needs the user to already have a deployment.

- **A render-time TypeError reads as a renderer crash, not as an error.** The
  `deploymentItem` defect killed the tab with no stack, no console error and no
  DOM snapshot -- it imitates both a stack overflow and an OOM, and every probe
  that ran *inside* the page died with it. `errorCaptured` on the nearest
  component is what surfaced it; reach for that first next time rather than
  bisecting structure.
