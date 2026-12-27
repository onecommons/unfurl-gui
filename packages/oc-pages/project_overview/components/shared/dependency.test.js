import {shallowMount} from '@vue/test-utils'
import Vuex from 'vuex'
import Dependency from './dependency.vue'

jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))

// an unmatched requirement on an editable card is the only branch that renders Connect
function mountDependency({routerName, validConnections, readonly = false, actions = {}, context = 'template', routeName = 'deploymentDraftPage'}) {
    const store = new Vuex.Store({
        actions,
        getters: {
            getValidConnections: () => () => validConnections,
            requirementMatchIsValid: () => () => false,
            cardIsValid: () => () => false,
            resolveRequirementMatchTitle: () => () => '',
            availableResourceTypesForRequirement: () => () => [],
            isMobileLayout: () => false,
            resolveResourceTypeFromAny: () => () => null,
            cardStatus: () => () => null,
            getCurrentContext: () => context,
        },
    })
    return shallowMount(Dependency, {
        props: {
            card: {name: 'the_app'},
            dependency: {name: 'db', match: null, constraint: {name: 'db', resourceType: 'Store'}},
            readonly,
        },
        global: {
            plugins: [store],
            mocks: {__: s => s, $route: {name: routeName}, $router: {name: routerName}},
        },
    })
}

// getValidConnections is null when the card or the requirement's type doesn't resolve
describe.each(['dashboard', 'overview'])('with no connections to look up, in the %s app', (routerName) => {
    it('renders, with nothing to connect', () => {
        const wrapper = mountDependency({routerName, validConnections: null})
        expect(wrapper.vm.validConnections).toEqual([])
    })
})

it('hides Connect in the dashboard when nothing can be connected', () => {
    const page = {routerName: 'dashboard', routeName: 'dashboardEnvironments'}
    expect(mountDependency({...page, validConnections: []}).vm.canConnectServices).toBe(false)
    expect(mountDependency({...page, validConnections: [{name: 'the_db'}]}).vm.canConnectServices).toBe(true)
    // the editor offers the cloudmap's services too
    expect(mountDependency({routerName: 'dashboard', validConnections: []}).vm.canConnectServices).toBe(true)
})

it("asks for the cloudmap's services of a requirement Connect can show for", () => {
    const fetchCloudmapConnections = jest.fn()
    mountDependency({routerName: 'overview', validConnections: [], actions: {fetchCloudmapConnections}})
    expect(fetchCloudmapConnections).toHaveBeenCalledWith(expect.anything(), {requirement: expect.objectContaining({name: 'db'})})

    fetchCloudmapConnections.mockClear()
    mountDependency({routerName: 'overview', validConnections: [], readonly: true, actions: {fetchCloudmapConnections}})
    // the environment page saves through /update_environment, which can't import them
    mountDependency({routerName: 'dashboard', validConnections: [], context: 'environment', actions: {fetchCloudmapConnections}})
    expect(fetchCloudmapConnections).not.toHaveBeenCalled()
})
