import createDashboardRouter from './index'
import {openEditorInDashboard} from './open-editor'
import createOverviewRouter from '../../project_overview/router/index'

jest.mock('./routes', () => ({__esModule: true, default: [
    {name: 'dashboardHome', path: '/', component: {render: () => null}},
    {name: 'dashboardDeployments', path: '/-/deployments/:environment/:name', component: {render: () => null}},
]}))
jest.mock('../../project_overview/pages/projects/index.vue', () => ({render: () => null}))
jest.mock('../../project_overview/pages/templates/index.vue', () => ({render: () => null}))
jest.mock('../pages/edit-draft.vue', () => ({__esModule: true, default: {render: () => null}}))
jest.mock('oc_vue_shared/components/oc', () => ({PageNotFound: {render: () => null}, SignIn: {render: () => null}}))

const HOME = 'alice/dashboard'
const EDITOR = '/org/team/bp/-/overview/deployment-drafts/alice%2Fdashboard/prod/my-app?fn=My%20App'

function setup(getters = {}, path = `/${HOME}/-/deployments/prod/my-app`) {
    window.history.replaceState({}, '', path)
    const $store = {getters: {isDashboardLoaded: true, getHomeProjectPath: HOME, ...getters}}
    return {$store, $router: createDashboardRouter($store)}
}

beforeEach(() => {
    localStorage.clear()
    window.scrollTo = jest.fn()
    jest.spyOn(performance, 'now').mockReturnValue(1000)
})
afterEach(() => jest.restoreAllMocks())

it('opens the editor at the address the blueprint page gives it', async () => {
    const context = setup()
    expect(await openEditorInDashboard(EDITOR, context)).toBe(true)

    const {name, params, query} = context.$router.currentRoute
    expect(params).toMatchObject({project: ['org', 'team', 'bp'], dashboard: HOME, environment: 'prod', slug: 'my-app'})
    const overview = createOverviewRouter('org/team/bp/-/overview', context.$store)
    const {project, ...own} = params
    expect(window.location.pathname).toBe(new URL(overview.resolve({name, params: own, query}).href, window.location).pathname)
    expect(query).toEqual({fn: 'My App'})
    // as the editor resolves it to save, and then to leave
    expect(context.$router.resolve({name, params, query}).href).toBe(overview.resolve({name, params: own, query}).href)
    expect(context.$router.resolve({name: 'projectHome', query: {}}).href).toBe('/org/team/bp/-/overview')
})

it.each([
    ['another dashboard', {getHomeProjectPath: 'bob/dashboard'}],
    ['deployments not loaded', {isDashboardLoaded: false}],
    ['rows of the last visit', {deploymentsProgress: {loaded: 0}}],
    ['a critical error', {hasCriticalErrors: true}],
    ['a page open for a long time', {}, () => performance.now.mockReturnValue(5 * 60 * 1000)],
    ['a server set for the blueprint', {}, () => {
        localStorage['unfurl_gui:unfurl-server-url-dev'] = JSON.stringify({project: 'org/team/bp/-/overview', url: 'localhost:5001'})
    }],
])('leaves it to a page load for %s', async (...[, getters, arrange]) => {
    const context = setup(getters)
    arrange?.()
    expect(await openEditorInDashboard(EDITOR, context)).toBe(false)
    expect(window.location.pathname).toBe(`/${HOME}/-/deployments/prod/my-app`)
})

it.each([
    ['its own path', `/${HOME}`, `/${HOME}/-/deployments/prod/my-app`],
    ['the root, as standalone', '/', '/-/deployments/prod/my-app'],
])('keeps the dashboard\'s addresses under %s', (_, path, expected) => {
    const {$router} = setup({}, path)
    expect($router.currentRoute.name).toBe('dashboardHome')
    expect($router.resolve({name: 'dashboardDeployments', params: {environment: 'prod', name: 'my-app'}}).href).toBe(expected)
})
