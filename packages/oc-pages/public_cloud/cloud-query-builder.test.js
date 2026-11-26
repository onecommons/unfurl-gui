// The advanced search's type box: suggestions from the cloudmap as you type
import CloudQueryBuilder from './cloud-query-builder.vue'
import {mount, flushPromises} from '@vue/test-utils'

jest.mock('@gitlab/ui', () => ({
    GlIcon: {props: ['name', 'size'], render(h) { return h('span', {class: 'gl-icon', 'data-name': this.name}) }},
    GlFormCombobox: {
        props: ['value', 'tokenList', 'labelText', 'labelSrOnly', 'matchValueToAttr', 'placeholder'],
        render(h) {
            return h('input', {class: 'combobox', domProps: {value: this.value}, on: {input: e => this.$emit('input', e.target.value)}})
        }
    },
}))
// the request link's address: the server's own, with the page's cloudmap
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    cloudmapUrl: (endpoint, query) => `/services/unfurl-server${endpoint}?auth_project=me%2Fdashboard&${query.join('&')}`,
}))

const SUGGESTIONS = [{name: 'PostgresDB@unfurl.cloud/onecommons/std:generic_types', title: 'PostgresDB'}]

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

function typeBox(wrapper) {
    return wrapper.findComponent({name: 'GlFormCombobox'})
}

test('asks for types once typing pauses, and offers them', async () => {
    const suggestTypes = jest.fn(() => Promise.resolve(SUGGESTIONS))
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes}})

    await typeBox(wrapper).find('input').setValue('pos')
    await typeBox(wrapper).find('input').setValue('postg')
    expect(suggestTypes).not.toHaveBeenCalled()

    jest.advanceTimersByTime(300)
    await flushPromises()
    expect(suggestTypes).toHaveBeenCalledTimes(1)
    expect(suggestTypes).toHaveBeenCalledWith('postg')
    expect(typeBox(wrapper).props('tokenList')).toEqual(SUGGESTIONS)
})

test('picking a suggestion fills in its full name', async () => {
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes: () => Promise.resolve([])}})

    typeBox(wrapper).vm.$emit('input', SUGGESTIONS[0])
    await flushPromises()

    expect(wrapper.find('[data-testid="query-request"]').text()).toEqual(`/cloudmap?type=${SUGGESTIONS[0].name}`)
    expect(wrapper.emitted('change').at(-1)[0].typeName).toEqual(SUGGESTIONS[0].name)
})

test('in the types section a type compares their names, as a subtype or a supertype', async () => {
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes: () => Promise.resolve([])}})
    await wrapper.find('[data-testid="query-kind"]').setValue('types')
    await typeBox(wrapper).find('input').setValue('T@x')

    expect(wrapper.find('[data-testid="query-request"]').text()).toEqual('/cloudmap?kind=types&filter=/name<:["T@x"]')
    await wrapper.find('[data-testid="query-type-mode"]').setValue('super')
    expect(wrapper.find('[data-testid="query-request"]').text()).toEqual('/cloudmap?kind=types&filter=/name:>["T@x"]')
})


function pathBox(wrapper) {
    return wrapper.findAll('[data-testid="query-condition"] .combobox')[0]
}

test("the path box suggests the schema's fields for the kind, with their descriptions", async () => {
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes: () => Promise.resolve([])}})
    await wrapper.find('[data-testid="query-kind"]').setValue('services')
    await wrapper.find('[data-testid="query-add-condition"]').trigger('click')

    const combobox = wrapper.find('[data-testid="query-condition"]').findComponent({name: 'GlFormCombobox'})
    const paths = combobox.props('tokenList').map(field => field.path)
    expect(paths).toContain('/access')
    expect(paths).toContain('/metadata/title')
    // a field of another kind's records
    expect(paths).not.toContain('/default_branch')
    expect(combobox.props('tokenList').find(field => field.path == '/access').description).toMatch(/^Access to the service/)

    combobox.vm.$emit('input', {path: '/access', description: ''})
    await flushPromises()
    expect(wrapper.find('[data-testid="query-request"]').text()).toEqual('/cloudmap?kind=services&filter=/access=')
})

test("the request opens the server's answer; with nothing to ask, it's not a link", async () => {
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes: () => Promise.resolve([])}})
    expect(wrapper.find('[data-testid="query-request-link"]').exists()).toBe(false)

    await wrapper.find('[data-testid="query-kind"]').setValue('types')
    const link = wrapper.find('[data-testid="query-request-link"]')
    expect(link.attributes('href')).toEqual('/services/unfurl-server/cloudmap?auth_project=me%2Fdashboard&kind=types')
    expect(link.attributes('target')).toEqual('_blank')
    expect(link.attributes('rel')).toEqual('noopener')
})

test('copies the command, and says so', async () => {
    const copyText = jest.fn(() => Promise.resolve())
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes: () => Promise.resolve([]), copyText}})
    await wrapper.find('[data-testid="query-kind"]').setValue('types')

    const button = wrapper.find('[data-testid="query-copy-command"]')
    await button.trigger('click')
    await flushPromises()
    expect(copyText).toHaveBeenCalledWith('unfurl search \\\n  --kind types')
    expect(button.text()).toEqual('Copied')
    expect(button.find('.gl-icon').attributes('data-name')).toEqual('check')

    jest.advanceTimersByTime(2500)
    await flushPromises()
    expect(button.text()).toEqual('Copy')
})

test("says when the browser wouldn't copy", async () => {
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes: () => Promise.resolve([]), copyText: () => Promise.reject(new Error('denied'))}})
    await wrapper.find('[data-testid="query-copy-command"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="query-copy-command"]').text()).toEqual("Couldn't copy")
})


test("turns off the browser's own suggestions on its inputs", async () => {
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes: () => Promise.resolve([])}})
    await wrapper.find('[data-testid="query-add-condition"]').trigger('click')
    const inputs = wrapper.findAll('input')
    expect(inputs.length).toBeGreaterThan(2)
    expect(inputs.map(input => input.attributes('autocomplete'))).toEqual(inputs.map(() => 'off'))
})

function opLabels(row) {
    return row.findAll('[data-testid="query-op"] option').map(option => option.element.value)
}

test("a row's comparisons follow its field, and a type comparison's value suggests types", async () => {
    const suggestTypes = jest.fn(() => Promise.resolve(SUGGESTIONS))
    const wrapper = mount(CloudQueryBuilder, {props: {suggestTypes}})
    await wrapper.find('[data-testid="query-kind"]').setValue('services')
    await wrapper.find('[data-testid="query-add-condition"]').trigger('click')
    const row = () => wrapper.find('[data-testid="query-condition"]')

    await row().find('.combobox').setValue('/status')
    expect(opLabels(row())).not.toContain('<:')

    await row().find('.combobox').setValue('/type')
    expect(opLabels(row())).toContain('<:')
    await row().find('[data-testid="query-op"]').setValue(':>')
    // the value box suggests types, for the name after the last comma
    const value = row().find('[data-testid="query-type-value"]')
    expect(value.exists()).toBe(true)
    // (the mock combobox is its input)
    await value.setValue('A@x, postg')
    jest.advanceTimersByTime(300)
    await flushPromises()
    expect(suggestTypes).toHaveBeenLastCalledWith('postg')
    value.findComponent({name: 'GlFormCombobox'}).vm.$emit('input', SUGGESTIONS[0])
    await flushPromises()
    expect(wrapper.find('[data-testid="query-request"]').text())
        .toEqual(`/cloudmap?kind=services&filter=/type:>["A@x","${SUGGESTIONS[0].name}"]`)

    // a field that holds no types takes the type comparison away
    await row().find('.combobox').setValue('/status')
    expect(row().find('[data-testid="query-op"]').element.value).toEqual('=')
    expect(row().find('[data-testid="query-type-value"]').exists()).toBe(false)
})
