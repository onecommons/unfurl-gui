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
- **gdk** — Unfurl Cloud at gdk.test: 19.3 until 2026-12-15, then 19.7
  (`upgrade-19-7` in `~/_dev/gdk-oc/gitlab`); cells name 19.7 where it was. Start the server *outside* this
  checkout; see "Running against Unfurl Cloud" in the README.
- **staging** — `dev.unfurl.cloud`, GitLab 19.3.10 with `oc-pages` at `86809fce`
  since 2026-12-03 15:18 UTC, 19.3.7 with `db0f178a` before.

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
| `00_visitor/crawl_blueprints.cy.js`                         |  | unknown | unknown | pass 2026-12-03 (154 of 154 in 3m47s, after the 19.3 selector, scroll and sign-out fixes; deploy image v1.3.0-beta.4); production (prod19, 11a) 2026-12-11: pass 154/154 |
| `00_visitor/dev_settings.cy.js`                             |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (3 of 3 gates on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | n/a | n/a (fixture page: staging doesn't serve dist/fixtures; failed 2026-12-03 as expected) |
| `00_visitor/fork_inputs.cy.js`                              |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (5 runs: three gates, two screenshot runs, on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-16 on the Vue CLI build, rerun to compare its screenshots; pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | n/a | n/a (fixture page: staging doesn't serve dist/fixtures; failed 2026-12-03 as expected) |
| `00_visitor/form_fixture.cy.js`                             |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (5a023865 plus the uncommitted checkbox fix and its new test; the first run failed on a mistake in that test); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); failed 2026-12-26 in a gate between them (a late-save guard dropped every save where the route resolves after the form mounts; fixed); pass 2026-12-15 (5 runs: three gates, two screenshot runs, on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-16 on the Vue CLI build, rerun to compare its screenshots; pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache); pass 2026-12-27 (9fd72b59 plus the uncommitted change to read environment text such as `false` and `Yes` as unfurl does) | n/a | n/a (fixture page: staging doesn't serve dist/fixtures; failed 2026-12-03 as expected) |
| `00_visitor/gallery.cy.js`                                  |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (23 of 23 in 7 runs on gitlab-19-7-parity, up to 60a82281, @gitlab/ui 144: 4 with the tooltip shot as screenshotOverlay, the last 3 as screenshotFloating. The first gate run that day failed 2 of 23: 144 shows the tooltip as a fixed top-layer popover, screenshotElement hid it (zero height), and the aborted test left it open for the autostop test. Passing does not mean it looks right: against the vendored 19.3 CSS the tooltip renders misplaced with a white border; 144's floating-element CSS fixes it); pass 2026-12-15 on main (comparison run; same 5 baseline diffs as the branch); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-16 on the Vue CLI build, rerun to compare its screenshots; pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | n/a | n/a (fixture page: staging doesn't serve dist/fixtures; failed 2026-12-03 as expected) |
| `00_visitor/light_mode.cy.js`                               |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (2 of 2 on d83c2c46 plus the message /cloud shows in place of an empty chart); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (3 of 3 gates on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | pass 2026-09-15; failed 19.7 run 1, 2026-12-15: 2 pass, 1 fail, 1 pending (minecraft looked for in onecommons/testing: setup error); pass 19.7 run 2, 2026-12-15: 3 pass, 1 pending; pass 19.7 run 3, 2026-12-15: 3 pass, 1 pending; pass 19.7 run 4, 2026-12-15: 3 pass, 1 pending; pass 19.7 CI, 2026-12-16 (gitlab-oc e2e 49834183950): 3 of 3, 1 pending | pass 2026-12-03 (3, 1 pending, first in the run: makes its own environment; deploy image v1.3.0-beta.4); production (prod19, 11a) 2026-12-11: pass 3/4, 1 pending |
| `00_visitor/mobile_layout.cy.js`                            |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (2 of 2 on d83c2c46 plus the message /cloud shows in place of an empty chart); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (3 of 3 gates on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 on main (comparison run); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | pass 2026-11-21; failed 19.7 run 1, 2026-12-15: 0 of 3 pass (cascade: `visit(undefined)` after an earlier failure); pass 19.7 run 2, 2026-12-15 | pass 2026-12-03 (3 of 3, signed in via SIGNED_OUT_SPECS; deploy image v1.3.0-beta.4) |
| `00_visitor/route_smoke.cy.js`                              |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (2 of 2 on d83c2c46 plus the message /cloud shows in place of an empty chart); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (5 runs: three gates, two screenshot runs, on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 on main (comparison run); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); alone 2026-12-15 in 8 runs while fixing its screenshots (one with the 19.3 CSS swapped into dist/): 7 pass, 1 fail (the new sprite wait matched resource-timing names with their fragment; fixed); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds (5 pass, 1 pending); but the 2026-12-15 gate above shot `home` empty: the instances-only change dropped its `_default_provider` card, so nothing waited, and CI (49750720699) flagged dashboard-environment's size and two hover shots missing; pass 2026-12-16 alone with connections that are cards waited for again, all 9 shots matching the macOS baselines; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | pass 2026-09-15; failed 19.7 run 1, 2026-12-15: 1 pass, 4 fail, 1 pending (minecraft looked for in onecommons/testing: setup error); failed 19.7 run 2, 2026-12-15: 2 pass, 3 fail, 1 pending: ran before any deploying spec, so the new user's dashboard was empty (setup error; says nothing); failed 19.7 run 3, 2026-12-15: 4 pass, 1 fail, 1 pending, behind minecraft: a resource card below the panel's fold counted as hidden (fixed to wait for it to exist, uncommitted); failed 19.7 run 4, 2026-12-15: 4 pass, 1 fail, 1 pending: the panel fix held, then it waited for a card for the `primary_provider` connection, which the page lists as a provider, not a card (fixed to wait for instances only, uncommitted); failed 19.7 run 5, 2026-12-15: 4 pass, 1 fail, 1 pending: past the cards, the inputs forms below the panel's fold counted as hidden (fixed to wait for them to exist, uncommitted); pass 19.7 run 6, 2026-12-15: 5 pass, 1 pending (cloudmap), behind minecraft, with the panel and instances-only fixes; pass 19.7 run 8, 2026-12-16: 5 pass, 1 pending, behind minecraft, waiting again for connections the page shows as cards; pass 19.7 CI, 2026-12-16 (gitlab-oc e2e 49834183950): 5 of 5, 1 pending | pass 2026-12-03 (5, 1 pending, after minecraft: needs a deployment; deploy image v1.3.0-beta.4); production (prod19, 11a) 2026-12-11: pass 5/6, 1 pending |
| `00_visitor/visit_cloudchart.cy.js`                         |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (2 of 2 on d83c2c46 plus the message /cloud shows in place of an empty chart); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (3 of 3 gates on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | pass 2026-09-15; blocked 19.7 run 1, 2026-12-15: 1 of 11 pass. The GDK cloudmap holds 32 discovery records and no indexed types, and /cloud draws only from the cloudmap since 3b9d8fc9 (2026-11-25); the 2026-09-15 pass predates that, as staging 2026-12-03 failed the same way; blocked 19.7 run 2, 2026-12-15: 1 of 11 pass, as run 1; pass 19.7 CI, 2026-12-16 (gitlab-oc e2e 49834183950): 11 of 11; CI's image seeds the blueprints the local GDK's cloudmap lacks | pass 2026-12-09 (11 of 11, GitLab 19.3.10-26-12-08a with unfurl v1.3.0-beta.6; DEPLOY_IMAGE beta.6); production (prod19, 11a) 2026-12-11: pass 11/11 |
| `01_environments/a10.cy.js`                                 |  | n/a | failed 2026-09-15 | failed 2026-12-10 on 10b (20-spec batch, one shared user; see notes) |
| `01_environments/aws.cy.js`                                 |  | n/a | pass 2026-12-10 (--namespace onecommons/testing; environment delete waits for its queued write before reloading); failed 19.7 run 1, 2026-12-15: 1 of 3 pass (external-resource tab never shown: clicked while aria-disabled); pass 19.7 run 2, 2026-12-15: 3 of 3 with the uncommitted aria-disabled handling | failed 2026-12-10 on 10b (environment delete not reloaded in time; fixed since, uncommitted -- passes on gdk) |
| `01_environments/aws_role_arn.cy.js`                        |  | n/a | pass 2026-09-15; failed 19.7 run 1, 2026-12-15: 1 of 3 pass (`be.disabled` on an aria-disabled Save); pass 19.7 run 2, 2026-12-15: 3 of 3 with the uncommitted aria-disabled handling and scroll fix | pass 2026-12-10 on 10b, one user per spec |
| `01_environments/create_dashboard.cy.js`                    |  | n/a | pass 2026-12-10 (EXTERNAL=0, signed up by invite code; creates dashboard-<timestamp>, since signup already made 'dashboard'); failed 19.7 run 1, 2026-12-15: run without EXTERNAL=0 (setup error; says nothing); pass 19.7 run 2, 2026-12-15 (`EXTERNAL=0`) | pass 2026-12-10 on 10b (EXTERNAL=0; creates dashboard-<timestamp>) |
| `01_environments/digitalocean.cy.js`                        |  | n/a | pass 2026-09-15; failed 19.7 run 1, 2026-12-15: provider modal never closed; pass 19.7 run 2, 2026-12-15 | pass 2026-12-10 on 10b (20-spec batch, one shared user; see notes) |
| `01_environments/gcp.cy.js`                                 |  | n/a | pass 2026-12-10 (--namespace onecommons/testing; environment delete waits for its queued write before reloading); failed 19.7 run 1, 2026-12-15: 1 of 3 pass (`be.disabled` on an aria-disabled Save; Upload Service Account Key not found); pass 19.7 run 2, 2026-12-15 | failed 2026-12-10 on 10b (run with --namespace onecommons/blueprints; simple-blueprint is in onecommons/testing) |
| `01_environments/gcp_sign_in.cy.js`                         | deploy? | n/a | pass 2026-12-10 (--namespace onecommons/testing; environment delete waits for its queued write before reloading); pass 19.7 run 1, 2026-12-15: 3 of 3; pass 19.7 run 2, 2026-12-15 | failed 2026-12-10 on 10b (same environment-delete race; passes on gdk with the fix) |
| `01_environments/generic.cy.js`                             |  | n/a | pass 2026-09-16; pass 19.7 run 1, 2026-12-15; pass 19.7 run 2, 2026-12-15; pass 2026-12-27 (356fd89d plus the uncommitted rename of the "Generic" provider to "Self-Hosted") | pass 2026-12-10 on 10b (20-spec batch, one shared user; see notes) |
| `01_environments/github_token.cy.js`                        |  | n/a | failed 2026-09-15 | failed 2026-12-10 on 10b (20-spec batch, one shared user; see notes) |
| `01_environments/repeated_save.cy.js`                       |  | n/a | pass 2026-09-16; pass 19.7 run 1, 2026-12-15; failed 19.7 run 2, 2026-12-15: a 502 for the environment page while Rails reloaded code (says nothing); pass 19.7 run 3, 2026-12-15 | pass 2026-12-10 on 10b (20-spec batch, one shared user; see notes) |
| `blueprints/aws__baserow__baserow.cy.js`                    | dryrun, deploy | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 5 of 6 2026-12-15 on gitlab-19-7-parity, up to 60a82281 (@gitlab/ui 144): 3 of 3 alone, 2 of 3 in the gate. The failure: the overview stalled after the blueprint export, with no further requests and no browser error, and never showed deploy-template-aws. Whether main does it too is unknown; pass 2026-12-09 on main; pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; 2026-12-15, the same 6 runs after minecraft: pass 3 of 6 on each of gitlab-19-7-parity and main. Every failure is the overview stall (the browser never finished receiving the blueprint export), so the stall predates this branch; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | n/a | pass 2026-12-03 (dryrun, on 19.3.10) |
| `blueprints/aws__container-webapp__container-webapp.cy.js`  | dryrun, deploy | skip | skip | unknown |
| `blueprints/aws__container-webapp__dockerhub.cy.js`         | dryrun, deploy | skip | skip | unknown |
| `blueprints/aws__mediawiki__mariadb.cy.js`                  | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10) |
| `blueprints/aws__minecraft__minecraft.cy.js`                | dryrun, deploy | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports; then once on f751908b); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-26 (f65c0d2f plus the uncommitted /types commit pinning); pass 2026-12-26 (2 runs on main plus the uncommitted early blueprint fetch for drafts); pass 2026-12-15 (3 of 3 gates on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-10 (real cloudmap with the library-source fix; failed on the real cloudmap without it, as on staging); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; 2026-12-15, 6 runs of minecraft then baserow alternating gitlab-19-7-parity (plus the uncommitted tooltip-shot change and 19.7 CSS) and main: pass 2 of 6 on each. Failures began on the 4th run on both, while the machine was heavily loaded: either the create-environment button stayed disabled or the overview never rendered the blueprint; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | pass 2026-12-27, 19.7 (on 9aac2963, before its pin in the fork was pushed; deploy image v1.3.0-beta.6); pass 2026-12-27, 19.7 (2 dry runs on ca4a4d29 plus the draft editor inside the dashboard; deploy image v1.3.0-beta.6); pass 2026-12-26 (deploys; af1947f2 plus the uncommitted in-place editor, DEPLOY_IMAGE ghcr.io/aszs/unfurl-private:v1.3.0-beta.6); failed 2026-12-26 before that image was pulled to this Mac (the runner may not pull it); pass 2026-09-15; failed 19.7 run 1, 2026-12-15: the deploy job could not pull the deploy image (setup error); pass 19.7 run 2, 2026-12-15; pass 19.7 run 3, 2026-12-15; pass 19.7 run 4, 2026-12-15; pass 19.7 run 5, 2026-12-15; pass 19.7 run 6, 2026-12-15; pass 19.7 run 8, 2026-12-16; pass 19.7 CI, 2026-12-16 (gitlab-oc e2e 49834183950): 1 of 1 | pass 2026-12-10 (GitLab 10b, unfurl b676087, DRYRUN=1); rehearsal copy 2026-12-11: fail, harness only (its job 5242 was mis-assigned from the console and failed; the retry 5243 deployed ok); production (prod19, 11a) 2026-12-11: pass |
| `blueprints/aws__nestedcloud__nestedcloud.cy.js`            | dryrun, deploy | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (5a023865 plus the uncommitted checkbox fix; the full gate's run timed out waiting for environments at load 40-70, the rerun passed); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (3 of 3 gates on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 in 1 more gate on gitlab-19-7-parity plus the uncommitted tooltip-shot change (a second gate was stopped during it), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | unknown | unknown |
| `blueprints/aws__nextcloud__floatingip.cy.js`               | dryrun, deploy | pass 2026-11-20 | pass 2026-11-22; failed 19.7 run 1, 2026-12-15: the deploy job could not pull the deploy image (setup error); pass 19.7 run 2, 2026-12-15 | pass 2026-12-03 (dryrun, on 19.3.10) |
| `blueprints/aws__nextcloud__memorydb.cy.js`                 | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10) |
| `blueprints/aws__nextcloud__postgres.cy.js`                 | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10) |
| `blueprints/aws__nextcloud__sh.cy.js`                       | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10) |
| `blueprints/aws__nextcloud__volume.cy.js`                   | dryrun, deploy | fail 2026-12-03 (dryrun: std v1.1.1 lacks 1f3d719, which mocks the volume attachment in a dry run; with unfurl f3aa30ab it also needs the to_yaml fix) | unknown | pass 2026-12-03 (dryrun, with UNFURL_PACKAGE_RULES pointing std at testing, which has 1f3d719) |
| `blueprints/aws__wordpress__mysql.cy.js`                    | dryrun, deploy | unknown | pass 2026-11-22; failed 19.7 run 1, 2026-12-15: the deploy job could not pull the deploy image (setup error); pass 19.7 run 2, 2026-12-15 | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/aws__wordpress__sh.cy.js`                       | dryrun, deploy | unknown | pass 2026-11-22; failed 19.7 run 1, 2026-12-15: the deploy job could not pull the deploy image (setup error); pass 19.7 run 2, 2026-12-15 | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/az__container-webapp__container-webapp.cy.js`   | dryrun, deploy | skip | skip | unknown |
| `blueprints/az__nestedcloud__nestedcloud.cy.js`             | dryrun, deploy | skip | skip | unknown |
| `blueprints/az__nextcloud__nextcloud.cy.js`                 | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/az__nextcloud__sh.cy.js`                        | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/do__nestedcloud__nestedcloud.cy.js`             | dryrun, deploy | skip | skip | unknown |
| `blueprints/do__nextcloud__mail.cy.js`                      | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__baserow__sh.cy.js`                         | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__cachet__cachet.cy.js`                      | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__container-webapp__container-webapp.cy.js`  | dryrun, deploy | skip | skip | unknown |
| `blueprints/gcp__cronicle__cronicle.cy.js`                  | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__discourse__discourse.cy.js`                | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__etherpad__etherpad.cy.js`                  | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__ghost__ghost.cy.js`                        | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__mediawiki__mariadb.cy.js`                  | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__memos__memos.cy.js`                        | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__minecraft__minecraft.cy.js`                | dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__nestedcloud__nestedcloud.cy.js`            | dryrun, deploy | skip, pass 2026-11-20 | skip | unknown |
| `blueprints/gcp__nextcloud__fullsh.cy.js`                   | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__nextcloud__memorystore.cy.js`              | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__nextcloud__postgres.cy.js`                 | dryrun, deploy | pass 2026-11-20 | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__nextcloud__volume.cy.js`                   | dryrun, deploy | unknown | pass 2026-11-22; failed 19.7 run 1, 2026-12-15: the deploy job could not pull the deploy image (setup error); pass 19.7 run 2, 2026-12-15 | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/gcp__openvscode-server__openvscode-server.cy.js`| dryrun, deploy | unknown | unknown | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/k8s__container-webapp5__container-webapp.cy.js` | dryrun, deploy | skip | skip | unknown |
| `blueprints/k8s__ghost__ghost.cy.js`                        | dryrun, deploy | unknown | pass 2026-11-22 (dryrun, unfurl 49f78b87); failed 19.7 run 1, 2026-12-15: no options in the open dialog; failed 19.7 run 2, 2026-12-15: no `K8S_*` variables, so Save Changes stays disabled, and the uncommitted aria-disabled handling made the spec's forced click wait for it (fixed: a forced click no longer waits); failed 19.7 run 3, 2026-12-15: the new environment's page never loaded: the same environments-export ImportError; failed 19.7 run 4, 2026-12-15: the same ImportError; pass 19.7 run 7, 2026-12-15: alone, with placeholder values (K8S_BASE_URL=https://k8s.invalid:6443, K8S_AUTH_TOKEN, K8S_NAMESPACE=default, K8S_INSECURE=1); the dry run's cluster checks fail and are tolerated, and job 720 completes 11 of 11; failed 19.7 run 9, 2026-12-16: its environment create got a 409 and was rolled back, 20 s after shared-dashboard's teardown commit (docs/known-issue-deploy-after-job-push.md) | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `blueprints/k8s__wordpress__wordpress.cy.js`                | dryrun, deploy | unknown | pass 2026-11-22 (dryrun, unfurl 6ee21805); failed 19.7 run 1, 2026-12-15: no options in the open dialog; pass 19.7 run 2, 2026-12-15 | pass 2026-12-03 (dryrun, on 19.3.10, rate limits on) |
| `deployments/blueprint-deployment-count.cy.js`              | dryrun | n/a | pass 2026-11-21; failed 19.7 run 1, 2026-12-15: asked GraphQL about onecommons/testing/nextcloud, which does not exist (setup error); pass 19.7 run 2, 2026-12-15 (56 min: its deploy job waited 54 min for the runner) | failed 2026-12-10 on 10b, rerun with `OC_COUNT_DRY_RUN_DEPLOYMENTS=true` set: the deployment page never showed its job (deploy path read before the queued write committed; fix uncommitted) |
| `deployments/clone-draft.cy.js`                             | dryrun, deploy | skip, failed 2026-11-19 | pass 2026-11-21 (dryrun); failed 19.7 run 1, 2026-12-15: run with the wrong namespace (setup error; says nothing); failed 19.7 run 2, 2026-12-15: 1 of 2; cloning the deployed one threw in `cloneDeployment` (no ResourceType for a template): the gdk server's deployment-path export names types with an environment prefix (`az_…AzureCompute`) that its ResourceType lacks, a regression in the local unfurl checkout it runs; failed 19.7 run 4, 2026-12-15: 0 of 2: the same ImportError, after which `fetchProjectEnvironments` throws reading `_sourceinfo` on the untyped templates; not a test of unfurl's clone fix; pass 19.7 run 5, 2026-12-15: 2 of 2 on unfurl 9d059aac, on a dashboard no unshare had written the bad import into; pass 19.7 run 9, 2026-12-16: 2 of 2 | pass 2026-12-10 on 10b, one user per spec |
| `deployments/cloudmap-connect.cy.js`                        | dryrun | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (rerun on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9, at a load of 12-23; failed in the full gate before it at a load of 50-60 on 10 cores, on a 15 s wait: the page was still waiting for /types); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-15 (3 of 3 gates on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-10 (real cloudmap merged with the fixture's test records; failed without them: its Discourse service is fixture-only); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 3 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window); fail 2026-12-15 in a fourth (also with the screenshot asset wait): `card-the_app` not found in 15s, the page's /export took 10.3s and /types about 6s more, load average 13; pass in the fifth; pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | pass 2026-11-19; failed 19.7 run 1, 2026-12-15: external-resource tab, then the wrong namespace (setup error); pass 19.7 run 2, 2026-12-15 | failed 2026-12-10 on 10b (its Discourse service is fixture-only; a real instance has none) |
| `deployments/edit-draft.cy.js`                              | save only | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (5a023865 plus the uncommitted checkbox fix; the full run timed out at load 40-70, the rerun passed); pass 2026-12-27 (rerun on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9, at a load of 12-23; failed in the full gate before it at a load of 50-60 on 10 cores, on a 15 s wait: the third draft's row was not there while exports were still loading); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports; then once on f751908b); pass 2026-12-27 (after two other specs, on ca4a4d29 plus the draft editor inside the dashboard, final code; two earlier runs that day failed: the dashboard dialog landed on the blueprint page when Next came before the deployments had loaded, fixed since, then a wait in the spec that did not retry) | pass 2026-12-27, 19.7 (on 9aac2963, before its pin in the fork was pushed; deploy image v1.3.0-beta.6); pass 2026-12-27, 19.7 (on ca4a4d29 plus the draft editor inside the dashboard; deploy image v1.3.0-beta.6; before the local-only dialog fix) | unknown |
| `deployments/drafts.cy.js`                                  | dryrun, deploy | pass 2026-11-21 | pass 2026-12-10 (DRYRUN=1; saves through save-draft-btn instead of the first visible 'Save'); failed 19.7 run 1, 2026-12-15: run with the wrong namespace (setup error; says nothing); pass 19.7 run 2, 2026-12-15 | pass 2026-12-10 on 10b (saves through save-draft-btn) |
| `deployments/index-table-actions.cy.js`                     | dryrun | pass 2026-12-28, 2 of 2, without a queue and with one (unfurl ed6b3b39's `/delete_ensemble`; needs `UFSV_CLOUDMAP=fixture` or the network) | pass 2026-12-10 (with deleteDeployment waiting for the queued write; failed before it, the ensemble's GitLab delete racing the unfurl.yaml write); failed 19.7 run 1, 2026-12-15: 0 of 2 pass (external-resource tab never shown; also the wrong namespace); pass 19.7 run 2, 2026-12-15 | failed 2026-12-10 on 10b, alone too: the deleted deployment stays in the table |
| `deployments/k8s-secondary-provider.cy.js`                  | dryrun, deploy | unknown | pass 2026-11-22 (dryrun, unfurl 245d61a5: k8s host now dry-run); failed 19.7 run 1, 2026-12-15: external-resource tab, then the wrong namespace (setup error); pass 19.7 run 2, 2026-12-15 | pass 2026-12-10 on 10b, one user per spec |
| `deployments/library-type.cy.js`                            |  | pass 2026-12-10 (real cloudmap plus the fixture's test records) | unknown | pass 2026-12-10 (DRYRUN=1, unfurl-server and DEPLOY_IMAGE b676087) |
| `deployments/multiple-workflows.cy.js`                      | dryrun, deploy | pass 2026-11-22 (needs unfurl aa2c4a38) | pass 2026-12-27, 19.7 (dry run on ca4a4d29 plus the draft editor inside the dashboard; deploy image v1.3.0-beta.6); pass 2026-12-08 (both drafts deploy: a deploy write refused as a stale queueid is resent when nothing changed the draft's folder since its base; undeploy waits for Teardown to be offered; oc-pages 37f30d67 plus the uncommitted retry, deploy image v1.3.0-beta.4); failed 19.7 run 1, 2026-12-15: external-resource tab never shown; also the wrong namespace; pass 19.7 run 2, 2026-12-15 | failed 2026-12-10 on 10b with unfurl b676087 (stale queueid on the second deploy); passes on gdk's newer unfurl; production (prod19, 11a) 2026-12-11: fail (second draft refused, "the dashboard has changed since this page loaded": docs/known-issue-deploy-after-job-push.md) |
| `deployments/nested-tabs.cy.js`                             | dryrun, deploy | pass 2026-11-21 | unknown | pass 2026-12-10 (GitLab 10b, unfurl b676087, DRYRUN=1) |
| `deployments/node-filter.cy.js`                             | dryrun, deploy | pass 2026-11-21 | unknown | pass 2026-12-10 (GitLab 10b, unfurl b676087, DRYRUN=1) |
| `deployments/shared-dashboard.cy.js`                        | dryrun, deploy | n/a | pass 2026-11-20; failed 19.7 run 1, 2026-12-15: external-resource tab, then the wrong namespace (setup error); failed 19.7 run 2, 2026-12-15: 2 of 3; the external-resource save got a 409 and was rolled back, an undeploy job having pushed to the dashboard 15 s before (docs/known-issue-deploy-after-job-push.md); failed 19.7 run 3, 2026-12-15: 2 of 3; the GCP environment showed as Generic: the same environments-export ImportError; failed 19.7 run 4, 2026-12-15: 2 of 3: the same ImportError; pass 19.7 run 9, 2026-12-16: 3 of 3 | pass 2026-12-10 on 10b (3/3, with the helper skipping the store check when a Developer's save lands on its merge request; uncommitted); rehearsal copy 2026-12-11: fail 2/3 (deploy job: production's GCP blueprint needs `floating_ip`, which the spec leaves unset) |
| `deployments/shared-redis.cy.js`                            | dryrun, deploy | n/a | pass 2026-11-22; failed 19.7 run 1, 2026-12-15: run with the wrong namespace (setup error; says nothing); failed 19.7 run 2, 2026-12-15: no "Share in current environment" in the card: the share menu is portaled to <body> since 8c4c13f0 (2026-12-11); spec fixed, uncommitted; pass 19.7 run 3, 2026-12-15 with the share-menu fix; pass 19.7 run 4, 2026-12-15 | pass 2026-12-10 on 10b, one user per spec |
| `deployments/shared-volume-aws.cy.js`                       | dryrun, deploy | n/a | pass 2026-11-22 (dryrun); failed 19.7 run 1, 2026-12-15: 0 of 2 pass (external-resource tab never shown; also the wrong namespace); failed 19.7 run 2, 2026-12-15: 0 of 2; no "Share in current environment" in the card: the share menu is portaled to <body> since 8c4c13f0 (2026-12-11); spec fixed, uncommitted; pass 19.7 run 3, 2026-12-15: 2 of 2 with the share-menu fix; pass 19.7 run 4, 2026-12-15: 2 of 2, but its "Stop sharing" commit wrote `file: ../generic_types.yaml` (`repository: std`) into the AWS environment's imports, and every export of that environment failed after it (unfurl bug); pass 19.7 run 9, 2026-12-16: 2 of 2 on unfurl 11e623d5; the unshare only removes the shared instance, and the AWS environment's imports stay root-relative; pass 19.7 run 10, 2026-12-16: 2 of 2 with the new reload-after-unshare check | pass 2026-12-10 on 10b (2/2, after staging's std main and testing moved to 62919a4e) |
| `deployments/shared-volume-gcp.cy.js`                       | dryrun, deploy | n/a | pass 2026-12-10, 3 of 3 runs (a 4th didn't start: user creation failed), with waitForCommit; an earlier run that day, with the deploy wait edited mid-run, failed 0/2: page showed no job though the deploy path held the pipeline and its job succeeded); failed 19.7 run 1, 2026-12-15: run with the wrong namespace (setup error; says nothing); failed 19.7 run 2, 2026-12-15: 0 of 2; no "Share in current environment" in the card: the share menu is portaled to <body> since 8c4c13f0 (2026-12-11); spec fixed, uncommitted; failed 19.7 run 3, 2026-12-15: 0 of 2; the server's environments export raised ImportError ("Path not allowed outside of repository std") from 22:03 PST, an unfurl server bug; failed 19.7 run 4, 2026-12-15: 0 of 2: the environments-export ImportError from the import shared-volume-aws's unshare wrote; pass 19.7 run 9, 2026-12-16: 2 of 2, after shared-volume-aws on the same user; pass 19.7 run 10, 2026-12-16: 2 of 2 with the same check | failed 2026-12-10 on 10b, 1 of 2 (the shared volume's deployment showed no job) |
| `deployments/smorgasbord.cy.js`                             |  | pass 2026-12-28 (full gate plus edit-draft on 1fb061d1 plus the uncommitted deployment-delete fixes, and again on cfb9dcc3 plus the uncommitted switch to delete_ensemble, offline cloudmap; its new deleted-draft test simulates the list refresh); pass 2026-12-27 (full gate plus edit-draft on 5a023865 plus the uncommitted checkbox fix); pass 2026-12-27 (full gate plus edit-draft on "Fix the status dot and dark JSON on deployments", with unfurl e78c5fc9); pass 2026-12-27 (full gate plus edit-draft on 9aac2963, with unfurl 39003003, since amended to f751908b, which reuses unchanged exports; then once on f751908b); pass 2026-12-27 (3 full gates on ca4a4d29 plus the draft editor inside the dashboard, the last on its final code); pass 2026-12-26 (2 full gates on af1947f2 plus the uncommitted opening of the editor without a page load; the second also with its data fetched early and the way back in place); pass 2026-12-26 (f65c0d2f plus the uncommitted /types commit pinning); pass 2026-12-26 (2 runs on main plus the uncommitted early blueprint fetch for drafts); pass 2026-12-15 (5 runs: three gates, two screenshot runs, on gitlab-19-7-parity, up to 60a82281: @gitlab/ui 144, Vue 3.5.47, rc42 compat copies); pass 2026-12-15 on main (2 comparison runs); pass 2026-12-15 in 2 more gates on gitlab-19-7-parity plus the uncommitted tooltip-shot change (the second stopped during nestedcloud), and in 1 on main; pass 2026-12-15 in 5 gates with the 19.7 CSS copied into public/assets (uncommitted; the second with the panel container and the Noto Sans links fixed, the third also with a 1280x1000 headless window, the fourth and fifth also with the screenshot asset wait); pass 2026-12-15 alone, with headless Chrome given a 1280x1000 window (uncommitted); pass 2026-12-15 in the gate on gitlab-19-7-parity at 4d061070 plus the uncommitted route_smoke/aws_role_arn panel fixes, fresh builds; pass 2026-12-16 on an rspack build (2 gates: f337c625, then with the dev-server changes); pass 2026-12-27 in 3 gates (90fa3c95 plus the step-by-step dashboard loading, e3ec7797 plus the fix for deployments shown as drafts, then 8038f81b plus the uncommitted dashboard cache) | pass 2026-12-26 (4 of 4 on af1947f2 plus the uncommitted in-place editor work, with the spec leaving two other deployments first); before that, 2 of 5 on earlier states of it: failed on a save after leaving the form, on a change staged with no deployment name, and once on a sign-in page that took over 30 s; pass 2026-11-19; failed 19.7 run 1, 2026-12-15: saved and reloaded differ; failed 19.7 run 2, 2026-12-15: ran while Rails reloaded code (says nothing); failed 19.7 run 3, 2026-12-15: the reloaded draft's values were null: the server could not convert the DSL blueprint (`tosca.loader` has no `using_resolver`), so `the_app`'s type went unresolved and its properties were dropped; the saved commit has them. The GDK's workers, up since 14:27, mixed old and new unfurl code (`using_resolver` arrived with e4f304d2 at 15:46); pass 19.7 run 4, 2026-12-15 on fresh workers: run 3's failure was the workers' mixed code; pass 19.7 CI, 2026-12-16 (gitlab-oc e2e 49834183950): 1 of 1 | pass 2026-12-10 on 10b, one user per spec |
| `yarn test:ufsv-patch`                                      | dryrun | unknown | n/a | n/a |

## Provenance of the dated cells

- **gdk, 19.7 CI, 2026-12-16** -- gitlab-oc's e2e workflow, run 49834183950, on the gdk
  19.7 image (`upgrade-19-7` at ac341e685bb, oc-pages pinned to unfurl-gui d76d6bc7):
  minecraft, route_smoke, light_mode, visit_cloudchart and smorgasbord, 21 passing and
  2 pending. `visit_cloudchart`'s first 19.7 pass: the image seeds the blueprints, so
  its block on the local GDK is that instance's cloudmap, not 19.7.
- **gdk, 19.7, 2026-12-16, the reload check on a broken dashboard** -- a throwaway spec ran
  the same check as root impersonating run 4's user, whose AWS environment still imports
  `../generic_types.yaml`. It failed, as it should, on the ImportError the environments
  export returns, which shows unfurl 11e623d5 does not repair a dashboard already broken.
- **gdk, 19.7 run 10, 2026-12-16** -- both shared-volume specs on one new user, with the
  check that reloads the environments after "Stop sharing" and fails on an error. Both pass
  on unfurl 11e623d5.
- **gdk, 19.7 run 9, 2026-12-16** -- the specs the `../generic_types.yaml` import broke, on one
  new user, after restarting unfurl-backend on unfurl 11e623d5 ("Name a nested relative
  import's types from its repository's root"). 4 of 5 pass, and the backend logged no
  ImportError. `k8s__ghost` (placeholder `K8S_*` values) lost its environment create to the
  known 409 after `shared-dashboard`'s teardown push.
- **gdk, 19.7 run 8, 2026-12-16** -- `aws__minecraft__minecraft` then `route_smoke`, after
  `route_smoke` went back to waiting for every card: instances, and connections other than
  providers (environment.vue's `isProvider`, through `lookupCloudProviderAlias`). Both pass.
- **gdk, 19.7 run 7, 2026-12-15** -- `k8s__ghost` alone on a new user with placeholder `K8S_*`
  values, to see whether its dry run needs a reachable cluster. It doesn't: unfurl's connection
  check and Ansible's `k8s_info` lookups fail on `k8s.invalid` and are tolerated in a dry run,
  and the deploy job (720) completes 11 of 11 tasks. The spec passes. Leave `K8S_CONTEXT` and
  `K8S_CLUSTER_NAME` unset: the provider form renders neither input.
- **gdk, 19.7 run 6, 2026-12-15** -- `aws__minecraft__minecraft` then `route_smoke` on a new
  user, to check `route_smoke`'s fixes. Both pass.
- **gdk, 19.7 run 5, 2026-12-15** -- `aws__minecraft__minecraft`, `route_smoke`, `clone-draft` on a
  new user, same workers as run 4, with no shared-volume spec to write the bad import. 2 of 3
  pass: `clone-draft` passes, confirming unfurl 9d059aac, and `route_smoke` met the panel's
  fold once more, at the inputs forms.
- **gdk, 19.7 run 4, 2026-12-15** -- run 3's blueprint specs in the same order on freshly
  restarted unfurl-backend workers (unfurl 9d059aac, 22:24 PST), then `clone-draft`, then
  `smorgasbord` alone. 5 of 10 pass. `smorgasbord` passing shows run 3's failure was the
  workers' mixed code. The ImportError came back on the fresh workers: `shared-volume-aws`'s
  "Stop sharing" commit wrote `file: ../generic_types.yaml` with `repository: std` into the AWS
  environment's imports, a path that resolves only from `std`'s `aws/compute.yaml`, and every
  export of that environment failed from then on, taking the last four blueprint specs. In
  run 2 the share step failed first, so no unshare wrote it. Sent to the unfurl session.
- **gdk, 19.7 run 3, 2026-12-15** -- run 2's failures again (not `clone-draft`, an unfurl
  bug), with the uncommitted share-menu and forced-click fixes, `aws__minecraft__minecraft`
  first so `route_smoke` has a deployment, `onecommons/blueprints` then `onecommons/testing`.
  6 of 10 pass. The four left are not the specs': `smorgasbord` reloaded a draft the
  server exported with `the_app`'s type unresolved, because workers loaded before
  unfurl e4f304d2 (15:46) then imported a module that needs it, and from 22:03 PST every environments
  export for the run's dashboard raised `ImportError: Path not allowed outside of repository
  std: "../generic_types.yaml"` (`yamlloader.py` `resolve_url`), which took the last
  three blueprint specs. The server had been up since 14:27 on the local unfurl
  checkout; both went to the unfurl session with the clone-draft export bug,
  and the ImportError may be the same mixed code.
- **gdk, 19.7 run 2, 2026-12-15** -- the same 31 specs, each with its blueprint's
  namespace (`onecommons/testing` for `01_environments`, `mobile_layout`,
  `visit_cloudchart` and `smorgasbord`; `onecommons/blueprints` for the rest),
  `create_dashboard` with `EXTERNAL=0`, the deploy image pulled first, and the
  uncommitted aria-disabled handling in `commands.js` and `run-recreate-deployment.js`.
  21 of 31 pass. Quick reruns before it, with that handling: `aws` 3 of 3,
  `aws_role_arn` 2 of 3 (its alert scrolled out of the panel; fixed before run 2).
  From 19:18:05 to 19:18:24 PST Rails raised `NameError`s for its own API classes
  while reloading code, as 16 files under `oc/app` changed in the checkout: pages
  got a 502 and the runner's job requests three 403s, after which the runner asks
  for no jobs for an hour (its unhealthy-request defaults, 3 and 1h). `repeated_save`
  and `smorgasbord` ran inside that window, and `blueprint-deployment-count`'s
  deploy job sat queued 54 minutes. Took 2 h 10 min; about 1 h without the pause.
- **gdk, 19.7 run 1, 2026-12-15** -- every spec with a dated gdk pass, against GitLab
  19.7 (`upgrade-19-7` at dc9a05121be) with oc-pages from `gitlab-19-7-parity` plus
  the uncommitted 19.7 CSS work; `DRYRUN=1`, signed up by invite code, deploy image
  `ghcr.io/aszs/unfurl-private:v1.3.0-beta.6`. 3 of 31 specs pass (`gcp_sign_in`,
  `generic`, `repeated_save`). Three setup errors of mine make most of the other
  cells say nothing. Every spec but `smorgasbord` and the `01_environments` ones
  ran with `--namespace onecommons/testing`, which holds only simple-blueprint
  and smorgasbord, so whatever visited minecraft, memos, nestedcloud or nextcloud
  got a 404 or a null project. `create_dashboard` ran without `EXTERNAL=0`. And the
  deploy image was not pulled: the runner has no registry login, so all five
  deploy jobs failed `unauthorized` pulling it. What remains is not GitLab-side:
  19.7's `commons/gitlab_ui.js` sets `accessibleDisabledButton: true`, so a
  disabled GlButton carries `aria-disabled="true"` instead of the native
  attribute and drops clicks. `be.disabled` can never pass on one, and Cypress
  clicks one as soon as it is visible -- the "Add External Resource" click lands
  in the ~50-250 ms the page is still refreshing after a save, and the modal never
  opens. Standalone does not set the flag. Also: 19.7 scrolls a panel rather than
  the window, and Cypress counts what the panel has scrolled past as hidden.

- **standalone, 2026-12-16, the gate on an rspack build** -- `dist/` and `dist/fixtures/` built
  by the uncommitted `rspack.config.mjs` (`docs/rspack-migration-plan.md`), local `unfurl serve`.
  13 of 13 pass, 67 tests, 1 pending; all 48 shots unchanged at the default threshold. The
  four gallery shots the 0.1% check flags against the macOS baselines are pixel-identical
  to a rerun of `gallery`, `fork_inputs` and `form_fixture` on the Vue CLI build (30 of 30
  shots), so they predate rspack.
  A second gate, after the dev-server changes (`rspack.config.mjs`'s HMR settings, and
  unfurl's `gui.py` uncommitted in the local checkout the server ran): the same 13 of 13,
  48 unchanged, and the same four gallery shots at 0.1%; the app's built JS and CSS are
  byte-identical to the first gate's.
- **standalone, 2026-12-11, gate against `ghcr.io/onecommons/unfurl:git-sync-segments-server`
  (8d7bca20, unfurl 96e406d5's failed-batch fix) and `git-sync-segments` for `UNFURL_CMD`, with the
  rust proxy and redis:** all 13 gate specs pass, and the `JEST_PRE_CYPRESS` unfurl-server suite
  8/8, with oc-pages' fix for a 409 forgetting an earlier queued write. Its live test ("a write
  answered 409 while an earlier one is still queued") fails without the fix (awaitQueuedWrite
  returns null with the write still queued) and passes with it, against the same images.
  The same gate against the local unfurl checkout failed before cypress: every `/export` of
  `local:/tmp/unfurl-debug/ufsv` hit `get_project_url`'s `local:` assert (cause not yet found; not
  a server regression).

- **standalone, 2026-11-29** -- the full gate with local `unfurl serve`
  (unfurl `dbe2a5d5` plus the uncommitted `extends` change that became
  `19e40a33`), after unfurl-gui's converters started rebuilding a type's own
  name into `extends`. 11 of 13 pass. `cloudmap-connect` and
  `aws__nestedcloud__nestedcloud` fail: the server's export of the deployment
  `aws__baserow__baserow` had just created raised `TimeoutError: inference
  timeout` in the solver (`solver.py:731`), so every page listing deployments
  showed "An error occurred while fetching deployments". The other session was
  running unfurl's Rust and Python tests at the same time.
  - Rerun of baserow, cloudmap-connect and nestedcloud with nothing else
    running: baserow and cloudmap-connect pass; nestedcloud fails again, its
    own deployment's export raising the same `inference timeout`. So the
    timeout isn't load. The py314 `_rust` extension was rebuilt that morning
    (05:05); it is the same size as the other builds, so not obviously a
    debug build. Not investigated further yet.
  - A/B: with the `extends` change reverted, nestedcloud passes (2:39). Its
    solves took up to 1,402 ms for 19 templates against the 1.9 s budget
    (100 ms per template, `UNFURL_SOLVER_TIMEOUT`), so one pass doesn't
    separate the change from a flaky time budget.
  - With the change reapplied and `UNFURL_SOLVER_TIMEOUT=10000`, nestedcloud
    passes (2:25); its 18 and 19 template solves took 1,035 and 821 ms. The
    failures were the solver's time budget on the unoptimised (`--debug`)
    `_rust` build, not the change.
  - Against CI's release macOS wheel (aszs/unfurl-private run 46180952992,
    `v1.3.0-beta.1`, cp310) in a separate venv, default budget: solves of 11-13
    templates take 0.2-20 ms (1-2% of the budget), against 265-960 ms on the
    `--debug` build. baserow passes. nestedcloud fails before deploying: the
    beta.1 server rejects the test project's `repositories/std`, which the
    checkout's newer unfurl had written with a `file` field ("'file' was
    unexpected"). A test-setup mismatch, not the solver; rerun on a fresh
    project below.
  - Rerun on a fresh test project made by the wheel's own `unfurl`: baserow
    and nestedcloud pass at the default budget. nestedcloud's 18 and 19
    template solves take 23 ms (1.3% of the budget) against 1,035-1,402 ms on
    the `--debug` build, about 50x; no timeouts.

- **standalone in a container, 2026-11-28** -- the CI gate against the
  private server image `ghcr.io/aszs/unfurl-private:ci-run-server` (unfurl
  `23de904c`), the CI recipe with no local source
  mounted. unfurl-server jest 8 passed / 20 skipped; Cypress 10 of 13:
  route_smoke, mobile_layout, light_mode, gallery, dev_settings,
  fork_inputs, form_fixture, visit_cloudchart, smorgasbord and
  cloudmap-connect pass; `aws__minecraft__minecraft`, `aws__baserow__baserow`
  and `aws__nestedcloud__nestedcloud` fail in "Can recreate deployment"
  (`deployment.status` undefined after a dry-run deploy that ran no tasks;
  asdf in the project hit "Permission denied" on its own scripts). The
  cells above are local `unfurl serve` runs and are left as they were.
  Baseline the same day, the three specs against CI's image
  `ghcr.io/onecommons/unfurl:local-cloud-endpoint-server` (unfurl
  `7fe84489`): 0 of 3. minecraft fails identically (and asdf the same);
  baserow and nestedcloud fail earlier, waiting for a draft and for the
  `DiscourseApp` resource choice. So the shared failure is this container
  setup on macOS, not the image; CI's own runs of the gate passed on
  2026-11-09.
  Cause, found the same day: Docker Desktop shares host folders into
  containers through a `fakeowner` filesystem, on which `test -x` is true
  for mode-644 files. asdf (cloned into the project, on that share) then
  `exec`s its own non-executable command scripts, the tool install job
  fails, and unfurl aborts the dry run. With asdf v0.15.0 cloned onto a
  Docker volume mounted at `/opt/asdf`, and `UNFURL_CMD` adding
  `-v <volume>:/opt/asdf -e ASDF_DATA_DIR=/opt/asdf -e PATH=/opt/asdf/bin:...`
  (the server container mounting the volume too), all three pass against
  `ci-run-server`: 3/3.
  Also 3/3 with no asdf at all: the server in
  `ghcr.io/aszs/unfurl-private:git-sync-segments-server` (unfurl
  `fa5663f6`) and `UNFURL_CMD` in the main image `...:git-sync-segments`
  from the same build, with unfurl `1faa5fdb`'s four changed files mounted
  over it (the AsdfTool check finds the image's OpenTofu 1.13.1; no asdf
  install ran).
  And 3/3 with `UNFURL_CMD` in a local multi-stage build of the main image
  (`unfurl:slim-test`, unfurl `fdef9e00` with the check built in, 2.34 GB
  against 6.02 GB): no mounts, no asdf install.
  Full gate, 2026-11-28, against CI-built images from unfurl `94f2249f` (the
  multi-stage main image, 0.52 GB download): server in
  `ghcr.io/aszs/unfurl-private:git-sync-segments-server`, `UNFURL_CMD` in
  `...:git-sync-segments`, nothing mounted. unfurl-server jest 8 passed /
  20 skipped; Cypress 12 of 13, no asdf install, no "Permission denied".
  `aws__nestedcloud__nestedcloud` failed filling the draft's inputs
  (`input:first` never found) and passed when re-run alone against the
  same images: 1/1.
  UNFURL_CMD must have `$(id -u):$(id -g)` and `$PWD` expanded: the setup
  script word-splits it without command substitution.

- **standalone, 2026-11-28** -- the full gate with local `unfurl serve`
  (the unfurl checkout at `587d77a4`, run with `python -m unfurl` from the
  py314 tox env) and the uncommitted builder change that offers type
  libraries' types from the cloudmap: 13/13 (68 tests, 67 passed, 1
  pending). The server answered every `kind=types&any=/source,…` and
  `kind=artifacts&type=…TypeLibrary` request 200.
- **standalone, 2026-11-28, `deployments/library-type.cy.js`** (new,
  uncommitted) -- picks std's `GenericComputeInstance`, offered from the
  cloudmap for `host-for-container_service.host`: 0/1 in four runs. Twice
  on a selector; once on std `v1.1.1`, which the GUI's std exports resolve
  to and which doesn't define the type (the fixture cloudmap recorded a newer
  std); once with `UNFURL_PACKAGE_RULES="unfurl.cloud/onecommons/std
  #testing"`, which imports followed and the GUI's exports didn't. With the
  fixes since (exports follow the rule; a package the deployment imports
  offers no placeholders) the gate has no library placeholder to pick: the
  spec needs a type library its blueprints don't import.
- **standalone, 2026-11-28, `library-type.cy.js` on the test library**
  (`onecommons/testing/type_library_fixture`, recorded by hand in the
  fixture cloudmap): picks `TestCompute`, saves, reloads: 1/1, and the
  saved ensemble imports `types.yaml` from the library. With
  `assertNoErrors` added after the reload: 0/1 -- the reloaded draft fetches
  `/types` for the library's repository with no file, the server looks for
  `ensemble-template.yaml` (only std and unfurl-types get
  `dummy-ensemble.yaml`) and 500s, and the editor shows "Load blueprint
  types: failed to fetch types".
- **standalone, 2026-11-28, `library-type.cy.js` on the bare-service-template
  library** (`type_library_fixture` at `ece469d`: `service_template.yaml`, no
  dummy ensemble; unfurl from the checkout with `to_service_template` and the
  server's `service_template.yaml` fallback): 1/1 with `assertNoErrors` after
  the reload. Both of the library's `/types` requests -- the pick's, naming
  `service_template.yaml`, and the reloaded draft's, naming no file -- 200.
  The full gate the same way: 13/13 (68 tests, 67 passed, 1 pending).
- **standalone, 2026-11-28, after those fixes** -- the full gate, local
  `unfurl serve` from the checkout with the export-follows-package-rules
  change (no rules set): 13/13 (68 tests, 67 passed, 1 pending).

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

- **staging, 2026-12-10, the 20 other `01_environments/` and `deployments/` specs on GitLab 10b** (unfurl b676087,
  DRYRUN=1), one run with one test user: 3 passed (`digitalocean`, `generic`, `repeated_save`), 17 failed. Not 17
  bugs: `index-table-actions` failed to delete its `cy-delete-test-*` deployment, and from then on every deployments
  list showed "Unable to display cy-delete-test-… due to errors", failing `k8s-secondary-provider`,
  `multiple-workflows`, `shared-redis` and both volume specs on that alert. Also seen: an export 500 ("Load
  environments") twice, "stale queueid" creating an environment, `UNFURL_SKIP_SAVE` 404 in `shared-dashboard` (its other-user test timed out before switching back to the owner, so the next hook wrote the owner's variables as the other user),
  `a10` needing `EXTERNAL=0`, `github_token` needing a token. To be rerun one spec per user.
- **staging, 2026-12-03, after `SIGNED_OUT_SPECS`:** `mobile_layout` 3 of 3;
  `light_mode` first in a run (empty dashboard) 3 of 3 with 1 pending, now that it
  creates an environment when there is none; minecraft then `route_smoke` 5 of 5
  with 1 pending. Run first, `route_smoke` fails its home and deployments rows:
  it needs a deployment, as in the gate. A second signed-out crawl within the hour
  hit staging's 600-an-hour limit for visitors (429), and so did the signup after it.
- **staging, 2026-12-03, the two `00_visitor/` failures, rerun after fixing the
  specs:** both pass. Neither was an app bug. GitLab 19 scrolls the page inside a
  panel, and Cypress counts what is below its fold as hidden; the share dialog's
  "OK" is in `.modal-footer`, not a `<footer>`; the project page has a second tab
  set. The crawl now clears cookies first, and the `UNFURL_SKIP_SAVE` hook in
  `support/e2e.js` skips visitor specs (a signed-out visitor gets 401).
- **staging, 2026-12-03, `00_visitor/`** (deploy image v1.3.0-beta.4, minecraft
  first): `light_mode` and `route_smoke` pass. `mobile_layout` fails twice on the
  "Add External Resource" button: it is in the card footer in the saved page, but
  Cypress finds it not `:visible`. `crawl_blueprints` was stopped after 28
  minutes: on each of about 20 projects, "has blueprints" (twice: `cy.within()` on
  2 elements), "has a functional share button", "has README" and "can click
  star" failed. The four fixture specs can't run against a GitLab instance.
- **staging, 2026-12-03, the other 21 blueprint specs** — all passed, one
  after another with one test user, in 1:19:12 (each 3 to 6 minutes), with
  `FAIL_FAST_ENABLED=false`, the CI workflow's made-up credentials and
  `KUBECONFIG` unset. `gcp__nextcloud__volume` passed without the std rule.
- **staging, 2026-12-03, `aws__nextcloud__volume`** — passed once std's
  `testing` (62919a4, with 1f3d719) was on dev.unfurl.cloud and the run set
  `UNFURL_PACKAGE_RULES="unfurl.cloud/onecommons/* dev.unfurl.cloud/onecommons/*
  gitlab.com/onecommons/* dev.unfurl.cloud/onecommons/* dev.unfurl.cloud/onecommons/std #testing"`.
  The rule replaces the instance's for that run, so it repeats them. Without it,
  dry runs of volume blueprints fail until std is tagged.
- **staging, 2026-12-03, 28 blueprint specs** — 7 ran: 6 passed and
  `aws__nextcloud__volume` failed. **`FAIL_FAST_ENABLED`, copied from the CI
  workflow's env, skipped the other 21, and Cypress listed each as passing in
  about 90 ms.** Don't read a sub-second pass in that table as a pass.
- **staging, 2026-12-03, rate limits on** (600 web and 1,200 API requests an hour
  for each address that isn't signed in) — the same three specs, then three
  minecraft runs at once: all passed. No 429 in GitLab's or workhorse's log. The
  busiest address made 185 unsigned web requests and no unsigned API request.
- **staging, 2026-12-03, GitLab 19.3.10** — minecraft, `route_smoke` and
  `light_mode` all passed: 9 tests, 2 pending. project-home raised no error with
  the comments fix. minecraft passed once, so the scheduled-job race is only
  shown not to have hit this run.
- **staging, 2026-12-03** — minecraft, `route_smoke`, `light_mode` and
  `visit_cloudchart`, in that order. `route_smoke` failed on project-home's 404
  for the comments count: GitLab 19.3's API links the issue as a work item,
  which has no `discussions.json`; `issues/N/discussions.json` answers 200. All
  10 `visit_cloudchart` failures follow from "The cloudmap records no deployable
  types to draw".
- **staging, 2026-12-02, second run** — `aws__minecraft__minecraft` passed as a
  dry run in 2:40, with `DEPLOY_IMAGE=ghcr.io/aszs/unfurl-private:v1.3.0-beta.3`.
  The instance wasn't changed in between: the first run lost a race.
- **staging, 2026-12-02, first run** — the same spec and mode, 0 of 1.
  Sign-up, the dashboard and the environment worked, and the deploy job
  succeeded on the staging runner (Sysbox, Kubernetes 1.35). `withJob` found no
  job id: the page showed "Active pipeline expected, but not found", because it
  listed the jobs while the delayed deploy job was still `SCHEDULED`.
- **gdk, 2026-09-15** — `generic` alone, before the above was understood.
- **gdk, 2026-09-14** — `gcp_sign_in` was 2/3; not investigated.

## Gaps this table makes visible

- **staging has four specs recorded** — the other cells in that column are claims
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
