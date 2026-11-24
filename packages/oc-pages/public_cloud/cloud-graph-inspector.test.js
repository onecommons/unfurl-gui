import CloudGraphInspector from './cloud-graph-inspector.vue'
import { mount, flushPromises } from '@vue/test-utils'
import graph from './cloud-graph-inspector-mock.data.json'

// @gitlab/ui ships untransformed esm and jest does not transpile node_modules here; these
// two only need to pass their slots through for the inspector to render. render functions
// rather than templates, because jest resolves vue to the runtime-only build
jest.mock('@gitlab/ui', () => ({
    GlCard: {
        render(h) {
            return h('div', [this.$slots.header, this.$slots.default])
        }
    },
    GlBadge: {
        render(h) {
            return h('span', this.$slots.default)
        }
    },
}))

const ROOT_URL = graph.roots[0].url
const SOURCE_URL = graph.sections.Instantiations[ROOT_URL].rels.source[0].url

function notFound(url) {
    return Promise.reject(new Error(`no record at ${url}`))
}

// /graph answers with the mock for any url it holds, as a single-record walk would
function graphFetcher() {
    return jest.fn(url => {
        const known = Object.values(graph.sections).some(section => section[url])
        return known ? Promise.resolve(graph) : notFound(url)
    })
}

function instantiationFetcher(pages = [{keys: [ROOT_URL]}]) {
    let call = 0
    return jest.fn(() => Promise.resolve(pages[call++] || {keys: []}))
}

// the inspector reads window.location.hash in created(), so the hash has to be set first
async function mountAt(hash, {fetchGraph = graphFetcher(), fetchInstantiations = instantiationFetcher()} = {}) {
    window.location.hash = hash
    const wrapper = mount(CloudGraphInspector, {props: {fetchGraph, fetchInstantiations}})
    await flushPromises()
    return wrapper
}

// .group-toggle is the top level of the stack; nested subgroups reuse .group-label under
// .subgroup-toggle, so match on the toggle to keep this to one level
function groupLabels(wrapper) {
    return wrapper.findAll('.group-toggle .group-label').map(w => w.text())
}

function isOverview(wrapper) {
    return !wrapper.find('.focus-url').exists()
}

function overviewRows(wrapper) {
    return wrapper.findAll('.instantiation-row').map(w => w.text())
}

test('lists the instantiations when the hash carries no url', async () => {
    const fetchGraph = graphFetcher()
    const wrapper = await mountAt('#graph=', {fetchGraph})

    expect(isOverview(wrapper)).toBe(true)
    expect(overviewRows(wrapper)).toEqual([ROOT_URL])
    // the overview never asks for the whole graph
    expect(fetchGraph).not.toHaveBeenCalled()
})

test('pages through the instantiations', async () => {
    const fetchInstantiations = instantiationFetcher([
        {keys: ['a', 'b'], nextPageToken: 'after-b'},
        {keys: ['c']},
    ])
    const wrapper = await mountAt('#graph=', {fetchInstantiations})

    await wrapper.find('[data-testid="graph-load-more"]').trigger('click')
    await flushPromises()

    expect(fetchInstantiations).toHaveBeenLastCalledWith('after-b')
    expect(overviewRows(wrapper)).toEqual(['a', 'b', 'c'])
    expect(wrapper.find('[data-testid="graph-load-more"]').exists()).toBe(false)
})

test('says when the instantiations cannot be listed', async () => {
    const fetchInstantiations = jest.fn(() => Promise.reject(new Error('503 Service Unavailable')))
    const wrapper = await mountAt('#graph=', {fetchInstantiations})

    expect(wrapper.find('[data-testid="graph-instantiations-error"]').text()).toEqual('503 Service Unavailable')
})

test('fetches and focuses the node the hash names', async () => {
    const fetchGraph = graphFetcher()
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`, {fetchGraph})

    expect(fetchGraph).toHaveBeenCalledWith(ROOT_URL)
    expect(wrapper.find('.focus-url').text()).toEqual(ROOT_URL)
    expect(groupLabels(wrapper)).toEqual(['source', 'instantiated', 'inputs'])
})

test('says when the hash names a url the cloudmap does not have', async () => {
    // an empty focus view would read as a broken one
    const wrapper = await mountAt('#graph=root')

    expect(wrapper.find('.focus-url').text()).toEqual('root')
    expect(wrapper.find('[data-testid="graph-error"]').text()).toEqual('no record at root')
})

test('survives a hash with malformed escapes', async () => {
    // decodeURIComponent throws on a bare '%'
    const wrapper = await mountAt('#graph=%')

    expect(wrapper.find('[data-testid="graph-error"]').exists()).toBe(true)
})

test('follows a relation inside the fetched graph without another request', async () => {
    const fetchGraph = graphFetcher()
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`, {fetchGraph})

    const source = wrapper.findAll('.node-row.clickable').find(row => row.text().includes(SOURCE_URL))
    await source.trigger('click')
    await flushPromises()

    expect(wrapper.find('.focus-url').text()).toEqual(SOURCE_URL)
    expect(window.location.hash).toEqual(`#graph=${encodeURIComponent(SOURCE_URL)}`)
    expect(fetchGraph).toHaveBeenCalledTimes(1)
})

test('fetches a url the current graph does not hold', async () => {
    const other = {
        roots: [{url: 'other', kind: 'Artifact'}],
        sections: {Artifacts: {other: {kind: 'Artifact', url: 'other', rels: {}}}},
    }
    const fetchGraph = jest.fn(url => Promise.resolve(url == 'other' ? other : graph))
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`, {fetchGraph})

    wrapper.vm.selectUrl('other')
    await flushPromises()

    expect(fetchGraph).toHaveBeenLastCalledWith('other')
    expect(wrapper.vm.selectedKind).toEqual('Artifact')
})

test('finds components an older unfurl files under the kind itself', async () => {
    const components = {
        roots: [{url: 'comp', kind: 'Component'}],
        sections: {Component: {comp: {kind: 'Component', url: 'comp', rels: {uses: ['SomeType']}}}},
    }
    const wrapper = await mountAt('#graph=comp', {fetchGraph: jest.fn(() => Promise.resolve(components))})

    expect(groupLabels(wrapper)).toEqual(['uses'])
})

test('a stale response does not replace a newer selection', async () => {
    let resolveFirst
    const fetchGraph = jest.fn()
        .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
        .mockImplementation(() => Promise.resolve(graph))
    const wrapper = await mountAt('#graph=slow', {fetchGraph})

    wrapper.vm.selectUrl(ROOT_URL)
    await flushPromises()
    resolveFirst({sections: {}})
    await flushPromises()

    expect(wrapper.find('.focus-url').text()).toEqual(ROOT_URL)
    expect(groupLabels(wrapper)).toEqual(['source', 'instantiated', 'inputs'])
})

test('the focus view can get back to the overview', async () => {
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`)

    await wrapper.find('.focus-back').trigger('click')
    await flushPromises()

    expect(isOverview(wrapper)).toBe(true)
    expect(window.location.hash).toEqual('#graph=')
    expect(overviewRows(wrapper)).toEqual([ROOT_URL])
})

test('re-selecting the focused node does not stack history entries', async () => {
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`)
    const pushState = jest.spyOn(window.history, 'pushState')

    wrapper.vm.selectUrl(ROOT_URL, wrapper.vm.selectedKind)

    expect(pushState).not.toHaveBeenCalled()
})
