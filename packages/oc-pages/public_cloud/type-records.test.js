// The records of a type selected on the cloud chart (type-records.vue,
// cloudmap-catalog.ts fetchTypeRecords)
import {mount, flushPromises} from '@vue/test-utils'
import TypeRecords from './type-records.vue'
import {fetchTypeRecords} from './cloudmap-catalog'

const mockQueries = []
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getCloudmap: query => {
        mockQueries.push(query)
        return Promise.resolve({
            result: {
                services: {'https://discourse.example.com': {$key: 'https://discourse.example.com', metadata: {title: 'Our forum'}}},
                instantiations: {'git://example.com/dash.git#:ensemble.yaml': {$key: 'git://example.com/dash.git#:ensemble.yaml'}},
            },
        })
    },
}))

// render functions: jest resolves vue to the runtime-only build
jest.mock('@gitlab/ui', () => ({
    GlCard: {render(h) { return h('div', [this.$slots.header, this.$slots.default]) }},
}))

const DISCOURSE = 'DiscourseApp@unfurl.cloud/onecommons/blueprints/discourse'

test('asks for the records of the type and its subtypes, in every section', async () => {
    const page = await fetchTypeRecords(DISCOURSE)
    const params = new URLSearchParams(mockQueries[0].join('&'))
    expect(params.get('type')).toBe(DISCOURSE)
    expect(params.has('kind')).toBe(false)
    expect(page.records).toEqual([
        {section: 'services', key: 'https://discourse.example.com', title: 'Our forum', description: undefined},
        {section: 'instantiations', key: 'git://example.com/dash.git#:ensemble.yaml', title: undefined, description: undefined},
    ])
})

async function mountFor(fetchRecords) {
    const wrapper = mount(TypeRecords, {props: {typeName: DISCOURSE, fetchRecords}})
    await flushPromises()
    return wrapper
}

test('lists them by section, each leading into the graph', async () => {
    const wrapper = await mountFor(fetchTypeRecords)
    expect(wrapper.find('[data-testid=type-records-title]').text()).toBe('DiscourseApp')
    expect(wrapper.findAll('.records-section-title').map(h => h.text())).toEqual(['Services', 'Instantiations'])
    const links = wrapper.findAll('[data-testid=type-record] a')
    expect(links.map(a => a.text())).toEqual(['Our forum', 'git://example.com/dash.git#:ensemble.yaml'])
    expect(links[0].attributes('href')).toBe(`#graph=${encodeURIComponent('https://discourse.example.com')}`)
})

test("lists the type's own record first, and heads the pane with its title", async () => {
    const fetchType = name => Promise.resolve({section: 'types', key: name, title: 'Discourse'})
    const wrapper = mount(TypeRecords, {props: {typeName: DISCOURSE, fetchRecords: fetchTypeRecords, fetchType}})
    await flushPromises()
    expect(wrapper.findAll('[data-testid=type-records-title] span').map(s => s.text())).toEqual(['Discourse', 'DiscourseApp'])
    expect(wrapper.findAll('.records-section-title').map(h => h.text())).toEqual(['Type', 'Services', 'Instantiations'])
    expect(wrapper.find('[data-testid=type-record] a').attributes('href')).toBe(`#graph=${encodeURIComponent(DISCOURSE)}`)
})

test('says when the type has no records', async () => {
    const wrapper = await mountFor(() => Promise.resolve({records: [], nextPageToken: undefined}))
    expect(wrapper.find('[data-testid=type-records-empty]').exists()).toBe(true)
})

test("waits for the type's own record before saying there are none", async () => {
    let resolveType
    const fetchType = () => new Promise(resolve => { resolveType = resolve })
    const wrapper = mount(TypeRecords, {props: {
        typeName: DISCOURSE,
        fetchRecords: () => Promise.resolve({records: [], nextPageToken: undefined}),
        fetchType,
    }})
    await flushPromises()
    expect(wrapper.find('[data-testid=type-records-empty]').exists()).toBe(false)
    resolveType({section: 'types', key: DISCOURSE, title: 'Discourse'})
    await flushPromises()
    expect(wrapper.find('[data-testid=type-records-empty]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid=type-record]').length).toBe(1)
})

test('pages, and shows an error', async () => {
    const pages = [
        {records: [{section: 'services', key: 'a'}], nextPageToken: 'a'},
        {records: [{section: 'services', key: 'b'}], nextPageToken: undefined},
    ]
    const fetchRecords = jest.fn((_name, token) => Promise.resolve(pages[token ? 1 : 0]))
    const wrapper = await mountFor(fetchRecords)
    await wrapper.find('[data-testid=type-records-more]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid=type-record]').length).toBe(2)
    expect(fetchRecords).toHaveBeenLastCalledWith(DISCOURSE, 'a')

    const failing = await mountFor(() => Promise.reject(new Error('503 Service Unavailable')))
    expect(failing.find('[data-testid=type-records-error]').text()).toBe('503 Service Unavailable')
})
