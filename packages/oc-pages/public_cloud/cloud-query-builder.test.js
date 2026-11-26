// The advanced search's type box: suggestions from the cloudmap as you type
import CloudQueryBuilder from './cloud-query-builder.vue'
import {mount, flushPromises} from '@vue/test-utils'

jest.mock('@gitlab/ui', () => ({
    GlIcon: {render: h => h('span')},
    GlFormCombobox: {
        props: ['value', 'tokenList', 'labelText', 'labelSrOnly', 'matchValueToAttr', 'placeholder'],
        render(h) {
            return h('input', {class: 'combobox', domProps: {value: this.value}, on: {input: e => this.$emit('input', e.target.value)}})
        }
    },
}))
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({}))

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
