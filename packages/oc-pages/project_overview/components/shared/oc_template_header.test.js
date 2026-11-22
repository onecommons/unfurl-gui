// @gitlab/ui ships untransformed esm that jest does not transpile
jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))
import {shallowMount} from '@vue/test-utils'
import OcTemplateHeader from './oc_template_header.vue'

// a slow load renders the header before the blueprint is fetched, and it threw
// "Cannot read properties of undefined (reading 'projectIcon')"
it('renders before the blueprint has loaded', () => {
    const $store = {getters: new Proxy({}, {get: () => undefined})}
    const wrapper = shallowMount(OcTemplateHeader, {
        global: {mocks: {$store, $route: {params: {}, query: {}}, $router: {push: jest.fn()}}, stubs: {DetectIcon: true, ProjectIcon: true}},
    })
    expect(wrapper.find('h1').exists()).toBe(true)
})
