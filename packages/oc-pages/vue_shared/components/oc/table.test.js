import {shallowMount} from '@vue/test-utils'
import {computed} from 'vue'
import Vuex from 'vuex'
import TableComponent from './table.vue'

// @gitlab/ui ships untransformed esm that jest does not transpile out of
// node_modules; shallowMount stubs these anyway
jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))

const fields = [
    {key: 'environment', label: 'Environment'},
    {key: 'deployment', label: 'Deployment'},
]
const items = [
    {environment: 'gcp', deployment: 'a', context: {}},
    {environment: 'gcp', deployment: 'b', context: {}},
    {environment: 'aws', deployment: 'c', context: {}},
]

describe('table rows', () => {
    // gl-table deep-compares old and new rows whenever they change; with an
    // enumerable link back to the parent row, rows rebuilt equal by a reload
    // recursed until the stack overflowed
    test('link each child to its parent without an enumerable cycle', () => {
        const wrapper = shallowMount(TableComponent, {
            props: {items, fields},
            global: {plugins: [new Vuex.Store({})]},
        })
        const rows = wrapper.vm._items
        const child = rows.find(row => row._parent)

        expect(child).toBeTruthy()
        expect(child._parent._children).toContain(child)
        expect(Object.keys(child)).not.toContain('_parent')
        expect(() => JSON.stringify(rows)).not.toThrow()
    })

    // gl-table caches its filtered rows, and Vue 3 only notices changes made
    // through a proxy: expanding a cell did nothing
    test('are filtered again when a cell is expanded or collapsed', () => {
        const wrapper = shallowMount(TableComponent, {
            props: {items, fields},
            global: {plugins: [new Vuex.Store({})]},
        })
        const visible = computed(() => wrapper.vm._items.filter(row => wrapper.vm.filterFn(row)).length)
        const collapsed = visible.value

        wrapper.vm.toggleExpanded(0, 1)
        expect(visible.value).toBe(collapsed + 2)
        wrapper.vm.toggleExpanded(0, 1)
        expect(visible.value).toBe(collapsed)
    })

    // the dashboard adds deployments as they load, and refreshes them later
    test('stay expanded when the data changes, along with new siblings', async () => {
        const wrapper = shallowMount(TableComponent, {
            props: {items, fields},
            global: {plugins: [new Vuex.Store({})]},
        })
        const visible = () => wrapper.vm._items.filter(row => wrapper.vm.filterFn(row)).map(row => row.deployment)
        wrapper.vm.toggleExpanded(0, 1)
        expect(visible()).toEqual([undefined, 'a', 'b', 'c'])

        const more = [...items, {environment: 'gcp', deployment: 'd', context: {}}, {environment: 'aws', deployment: 'e', context: {}}]
        await wrapper.setProps({items: more})
        // aws was not expanded
        expect(visible()).toEqual([undefined, 'a', 'b', 'd', undefined])

        wrapper.vm.toggleExpanded(0, 1)
        await wrapper.setProps({items})
        expect(visible()).toEqual([undefined, 'c'])
    })
})
