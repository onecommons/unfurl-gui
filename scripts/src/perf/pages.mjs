/*
 * The pages a run loads, and the content that makes each one ready: elements
 * that exist only once its data is in, never the page's outermost div.
 * `reads` names the repositories it reads without naming a commit, so the ones
 * unfurl-server checks for new commits, whether or not the page waits for them.
 * `from` is a page to load first in the same tab, as a user would come from it.
 */
const USER = process.env.PERF_USER || 'user-20261211T154928380Z'
const ENVIRONMENT = process.env.PERF_ENVIRONMENT || 'aws-20261211t154928381z'
const DEPLOYMENT = process.env.PERF_DEPLOYMENT || 'cy-simultaneous-deployments-wgpm7723'
const DRAFT = process.env.PERF_DRAFT || 'cy-simultaneous-deployments-wgpm4804'
// the blueprint's template for ENVIRONMENT's cloud
const TEMPLATE = process.env.PERF_TEMPLATE || 'aws'
const BLUEPRINT = process.env.PERF_BLUEPRINT || 'onecommons/blueprints/minecraft'
const STD = 'onecommons/std'

const dashboard = `/${USER}/dashboard`
const row = [{selector: '.oc-table-row'}]
const editor = name => `/${BLUEPRINT}/-/overview/deployment-drafts/${encodeURIComponent(`${USER}/dashboard`)}/${ENVIRONMENT}/${name}`
const cards = [{selector: '[data-testid^="card-"]'}, {selector: '[data-testid="oc-inputs-form"]'}]

export const PAGES = {
  home: {path: dashboard, ready: row, reads: []},
  deployments: {path: `${dashboard}/-/deployments`, ready: row, reads: []},
  environment: {path: `${dashboard}/-/environments/${ENVIRONMENT}`, ready: [{selector: '[data-testid="dashboard-environment-page"] .oc-card'}], reads: [STD]},
  deployment: {path: `${dashboard}/-/deployments/${ENVIRONMENT}/${DEPLOYMENT}`, ready: [{selector: '[data-testid^="card-"]'}], reads: []},
  blueprint: {path: `/${BLUEPRINT}/-/overview`, ready: [{selector: '[data-testid^="deploy-template-"]'}], reads: [BLUEPRINT, STD]},
  draft: {path: editor(DRAFT), ready: cards, reads: [BLUEPRINT, STD]},
  // the address the blueprint page's deploy dialog opens; nothing exists until it's saved
  new: {from: 'blueprint', path: `${editor('perf-new-deployment')}?ts=${TEMPLATE}&fn=Perf+new+deployment&tn=${TEMPLATE}`, ready: [{selector: '[data-testid^="create-dependency-"]'}], reads: [BLUEPRINT, STD]},
}
