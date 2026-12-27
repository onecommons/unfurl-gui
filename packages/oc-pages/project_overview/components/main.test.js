import {shallowMount, flushPromises} from '@vue/test-utils'
import Main from './main.vue'
import {OC_PROJECT_VIEW_DRAFT_DEPLOYMENT, OC_PROJECT_VIEW_EDIT_DEPLOYMENT, OC_PROJECT_VIEW_HOME} from '../router/constants'

jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))

// The fork never sets gon.home_project, so the overview names the dashboard
// from the route. A dashboard project with another name must not fall back
// to the default name.
it('takes the namespace and the dashboard from the route', async () => {
    window.gon = {}
    const $store = {
        getters: new Proxy({getHomeProjectPath: null}, {has: () => true, get: (t, k) => t[k]}),
        dispatch: jest.fn(() => Promise.resolve()),
        commit: jest.fn(),
    }
    shallowMount(Main, {
        global: {
            mocks: {$store, $route: {params: {dashboard: encodeURIComponent('org/team/mydash')}, query: {}, name: 'projectHome'}, $router: {push: jest.fn()}, $projectGlobal: {}},
            stubs: {RouterView: true},
        },
    })
    await flushPromises()
    expect($store.commit).toHaveBeenCalledWith('setCurrentNamespace', 'org/team')
    expect($store.commit).toHaveBeenCalledWith('setDashboardName', 'mydash')
})

// they don't depend on each other, and one after the other they were most of a draft page's wait
it('starts the blueprint export before a draft\'s environments have loaded', async () => {
    window.gon = {current_user_id: 1, home_project: 'me/dashboard'}
    const $store = {
        getters: new Proxy({getHomeProjectPath: 'me/dashboard'}, {has: () => true, get: (t, k) => t[k]}),
        dispatch: jest.fn(action => action == 'ocFetchEnvironments' ? new Promise(() => {}) : Promise.resolve()),
        commit: jest.fn(),
    }
    const mount = name => shallowMount(Main, {
        global: {
            mocks: {$store, $route: {params: {environment: 'aws', slug: 'draft'}, query: {bprev: 'v2'}, name}, $router: {push: jest.fn()}, $projectGlobal: {projectPath: 'org/wp'}},
            stubs: {RouterView: true},
        },
    })
    mount(OC_PROJECT_VIEW_DRAFT_DEPLOYMENT)
    await flushPromises()
    expect($store.dispatch).toHaveBeenCalledWith('prefetchProject', {projectPath: 'org/wp', blueprintPath: undefined, branch: 'v2'})

    for(const name of [OC_PROJECT_VIEW_EDIT_DEPLOYMENT, OC_PROJECT_VIEW_HOME]) {
        $store.dispatch.mockClear()
        mount(name)
        await flushPromises()
        expect($store.dispatch).toHaveBeenCalledWith('ocFetchEnvironments', expect.anything())
        expect($store.dispatch).not.toHaveBeenCalledWith('prefetchProject', expect.anything())
    }
})
