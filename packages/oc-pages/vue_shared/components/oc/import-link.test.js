import {shallowMount} from '@vue/test-utils'
import Vuex from 'vuex'
import ImportLink from './import-link.vue'
import environments from 'oc_pages/project_overview/store/modules/environments'

jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))

function mountLink(card) {
    const store = new Vuex.Store({
        modules: {environments},
        getters: {getHomeProjectPath: () => 'org/dash'},
    })
    store.commit('setDeploymentPaths', [{name: 'environments/prod/org/wp/shop', environment: 'prod'}])
    return shallowMount(ImportLink, {props: {card}, global: {plugins: [store], mocks: {__: s => s}}})
}

it("links a resource shared from one of the home project's deployments", () => {
    expect(mountLink({name: '____prod__shop__db', imported: 'shop:db'}).vm.show).toBe(true)
})

// connected from the cloudmap: its __<deployment folder>__<node> name is no shared instance's
it("shows nothing for an import from another project's ensemble", () => {
    expect(mountLink({name: '__odoo-aws-1__the_app', imported: 'odoo-aws-1:the_app'}).vm.show).toBe(false)
})
