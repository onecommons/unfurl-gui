import CloudGraphInspector from './cloud-graph-inspector.vue'
import { mount, flushPromises } from '@vue/test-utils'
import graph from './cloud-graph-inspector-mock.data.json'
import {graphHash, stampHistory} from './pane-history'
import {emptyQuery} from './cloudmap-query'
import CloudQueryBuilder from './cloud-query-builder.vue'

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
    GlIcon: {
        props: ['name', 'size'],
        render(h) {
            return h('span', {class: 'gl-icon', 'data-name': this.name})
        }
    },
    // the advanced search's path and type boxes: an input that emits what's typed
    GlFormCombobox: {
        props: ['value', 'tokenList', 'labelText', 'labelSrOnly', 'matchValueToAttr', 'placeholder'],
        render(h) {
            return h('input', {class: 'combobox', domProps: {value: this.value}, on: {input: e => this.$emit('input', e.target.value)}})
        }
    },
}))
// cloudmap-catalog's own client; the inspector is handed fetchers instead
// the request link's address: the server's own, with the page's cloudmap
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    cloudmapUrl: (endpoint, query) => `/services/unfurl-server${endpoint}?auth_project=me%2Fdashboard&${query.join('&')}`,
}))

const ROOT_URL = graph.roots[0].url
const SOURCE_URL = graph.sections.Instantiations[ROOT_URL].rels.source[0].url

// a type in a record's types box: its name and constraint, as they read
function typeLabel(type) {
    const constraint = type.find('.record-type-constraint')
    return [type.find('.record-type-name').text(), constraint.exists() ? constraint.text() : ''].filter(Boolean).join(' ')
}

// a type whose name is also read as a repository's url, as /cloudmap/graph answers for a blueprint's type
const TYPE = 'App@example.com/org/app'
const TYPE_GRAPH = {
    roots: [{url: TYPE, kind: 'Repository'}, {url: TYPE, kind: 'Type'}],
    sections: {
        Repositories: {[TYPE]: {kind: 'Repository', url: TYPE, rels: {contains: [{kind: 'Artifact', url: 'git://example.com/org/app.git#:unfurl.yaml'}]}}},
        Types: {[TYPE]: {kind: 'Type', url: TYPE, rels: {extends: ['WebApp']}}},
    },
}

function notFound(url) {
    return Promise.reject(new Error(`no record at ${url}`))
}

// /cloudmap/graph answers with the mock for any url it holds, as a single-record walk would
function graphFetcher() {
    return jest.fn(url => {
        if(url == TYPE) return Promise.resolve(TYPE_GRAPH)
        const known = Object.values(graph.sections).some(section => section[url])
        return known ? Promise.resolve(graph) : notFound(url)
    })
}

const typeRecords = {
    records: [
        {section: 'services', key: 'https://app.example.com', title: 'Our app'},
        {section: 'instantiations', key: ROOT_URL},
    ],
    nextPageToken: undefined,
}

function fetchers(overrides = {}) {
    return {
        fetchGraph: graphFetcher(),
        fetchSectionCounts: jest.fn(() => Promise.resolve({types: 112, services: 1, artifacts: 74})),
        fetchTypeRecords: jest.fn(() => Promise.resolve(typeRecords)),
        fetchTypeRecord: jest.fn(name => Promise.resolve({section: 'types', key: name, title: 'The App'})),
        searchRecords: jest.fn(() => Promise.resolve({
            hits: [{section: 'artifacts', key: 'git://example.com/org/app.git#:unfurl.yaml'}, {section: 'types', key: TYPE, title: 'The App'}],
            nextPageToken: undefined,
        })),
        findKey: jest.fn(() => Promise.resolve([])),
        queryRecords: jest.fn((params, token) => Promise.resolve(token ?
            {hits: [{section: 'types', key: 'B@x', title: 'B'}]} :
            {hits: [{section: 'types', key: 'A@x', title: 'A'}], nextPageToken: 'A@x'})),
        fetchRecord: jest.fn(() => Promise.resolve(undefined)),
        listSection: jest.fn((section, token) => Promise.resolve(token ?
            {hits: [{section, key: 'git://x#:c'}]} :
            {hits: [{section, key: 'git://x#:a', title: 'A'}, {section, key: 'git://x#:b'}], nextPageToken: 'git://x#:b'})),
        reportFoundTypes: jest.fn(),
        ...overrides,
    }
}

let wrappers = []

// the inspector reads window.location.hash in created(), so the hash has to be set first
async function mountAt(hash, props = fetchers()) {
    window.location.hash = hash
    await flushPromises()
    const wrapper = mount(CloudGraphInspector, {props})
    wrappers.push(wrapper)
    await flushPromises()
    return wrapper
}

// a click changes the hash; the inspector follows it on hashchange
async function navigated() {
    await flushPromises()
    await flushPromises()
}

// the builder holding `state`, as if picked row by row
async function build(wrapper, state) {
    wrapper.findComponent(CloudQueryBuilder).vm.state = state
    await flushPromises()
}

afterEach(() => {
    localStorage.clear()
    // each removes its hashchange listener
    wrappers.forEach(w => w.unmount())
    wrappers = []
})

// .group-toggle is the top level of the stack; nested subgroups reuse .group-label under
// .subgroup-toggle, so match on the toggle to keep this to one level
function groupLabels(wrapper) {
    return wrapper.findAll('.group-toggle .group-label').map(w => w.text())
}

function focusKey(wrapper) {
    return wrapper.find('.focus-key').text()
}

test('with nothing selected, says what to do and what the cloudmap holds', async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)

    expect(wrapper.find('[data-testid="graph-overview"]').text()).toContain('Select a type on the chart')
    expect(wrapper.find('[data-testid="graph-counts"]').text())
        .toEqual('This cloudmap holds 112 types, 74 artifacts and 1 service.')
    // the overview never asks for the whole graph
    expect(props.fetchGraph).not.toHaveBeenCalled()
})

test('says when the cloudmap cannot be counted', async () => {
    const wrapper = await mountAt('', fetchers({fetchSectionCounts: () => Promise.reject(new Error('503 Service Unavailable'))}))

    expect(wrapper.find('[data-testid="graph-counts-error"]').text()).toEqual('503 Service Unavailable')
})

test('fetches and focuses the node the hash names', async () => {
    const props = fetchers()
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`, props)

    expect(props.fetchGraph).toHaveBeenCalledWith(ROOT_URL)
    expect(focusKey(wrapper)).toEqual(ROOT_URL)
    const rels = graph.sections.Instantiations[ROOT_URL].rels
    expect(groupLabels(wrapper)).toEqual(['source', 'instantiated', 'inputs'].map(label => `${label} (${rels[label].length})`))
})

test('says when the hash names a url the cloudmap does not have', async () => {
    // an empty focus view would read as a broken one
    const wrapper = await mountAt('#graph=root')

    expect(focusKey(wrapper)).toEqual('root')
    expect(wrapper.find('[data-testid="graph-error"]').text()).toEqual('no record at root')
})

test('survives a hash with malformed escapes', async () => {
    // decodeURIComponent throws on a bare '%'
    const wrapper = await mountAt('#graph=%')

    expect(wrapper.find('[data-testid="graph-error"]').exists()).toBe(true)
})

test('follows a relation inside the fetched graph without another request', async () => {
    const props = fetchers()
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`, props)

    const source = wrapper.findAll('.node-row.clickable').find(row => row.text().includes(SOURCE_URL))
    await source.trigger('click')
    await navigated()

    expect(focusKey(wrapper)).toEqual(SOURCE_URL)
    expect(window.location.hash).toEqual(graphHash(SOURCE_URL, wrapper.vm.selectedKind))
    expect(props.fetchGraph).toHaveBeenCalledTimes(1)
})

test('fetches a url the current graph does not hold', async () => {
    const other = {
        roots: [{url: 'other', kind: 'Artifact'}],
        sections: {Artifacts: {other: {kind: 'Artifact', url: 'other', rels: {}}}},
    }
    const fetchGraph = jest.fn(url => Promise.resolve(url == 'other' ? other : graph))
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`, fetchers({fetchGraph}))

    wrapper.vm.selectUrl('other')
    await navigated()

    expect(fetchGraph).toHaveBeenLastCalledWith('other')
    expect(wrapper.vm.selectedKind).toEqual('Artifact')
})

test('finds components an older unfurl files under the kind itself', async () => {
    const components = {
        roots: [{url: 'comp', kind: 'Component'}],
        sections: {Component: {comp: {kind: 'Component', url: 'comp', rels: {uses: ['SomeType']}}}},
    }
    const wrapper = await mountAt('#graph=comp', fetchers({fetchGraph: jest.fn(() => Promise.resolve(components))}))

    expect(groupLabels(wrapper)).toEqual(['uses (1)'])
})

test('a stale response does not replace a newer selection', async () => {
    let resolveFirst
    const fetchGraph = jest.fn()
        .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
        .mockImplementation(() => Promise.resolve(graph))
    const wrapper = await mountAt('#graph=slow', fetchers({fetchGraph}))

    wrapper.vm.selectUrl(ROOT_URL)
    await navigated()
    resolveFirst({sections: {}})
    await flushPromises()

    expect(focusKey(wrapper)).toEqual(ROOT_URL)
    expect(groupLabels(wrapper).map(label => label.split(' ')[0])).toEqual(['source', 'instantiated', 'inputs'])
})

test("the kind in the hash picks the type, not the repository its name reads as", async () => {
    const wrapper = await mountAt(graphHash(TYPE, 'Type'))

    expect(wrapper.vm.selectedKind).toEqual('Type')
    expect(groupLabels(wrapper)[0]).toEqual('extends (1)')
})

test("a type's card has its title and lists the records typed with it", async () => {
    const props = fetchers()
    const wrapper = await mountAt(graphHash(TYPE, 'Type'), props)

    expect(wrapper.find('[data-testid="graph-title"]').text()).toEqual('The App')
    expect(props.fetchTypeRecords).toHaveBeenCalledWith(TYPE, undefined)
    expect(groupLabels(wrapper)).toContain('records of this type (2)')
    const rows = wrapper.findAll('[data-testid="graph-type-record"]')
    expect(rows.map(row => row.find('.node-label').text())).toEqual(['Our app', ROOT_URL])

    await rows[1].trigger('click')
    await navigated()

    expect(window.location.hash).toEqual(graphHash(ROOT_URL, 'Instantiation'))
    expect(wrapper.vm.selectedKind).toEqual('Instantiation')
})

test('a collapsed group says so, and how many it holds', async () => {
    const wrapper = await mountAt(graphHash(TYPE, 'Type'))
    const toggle = wrapper.find('.group-toggle')

    expect(toggle.attributes('aria-expanded')).toEqual('true')
    await toggle.trigger('click')

    expect(toggle.attributes('aria-expanded')).toEqual('false')
    expect(toggle.find('.gl-icon').attributes('data-name')).toEqual('chevron-right')
    expect(toggle.find('.group-count').text()).toEqual('(1)')
})

test('Back returns to the record before, and shows only when there is one', async () => {
    window.addEventListener('hashchange', stampHistory)
    try {
        window.location.hash = ''
        await flushPromises()
        stampHistory()
        const wrapper = await mountAt(graphHash(TYPE, 'Type'))
        const before = wrapper.vm.depth

        await wrapper.findAll('[data-testid="graph-type-record"]')[1].trigger('click')
        await navigated()

        expect(wrapper.vm.depth).toEqual(before + 1)
        await wrapper.find('[data-testid="graph-back"]').trigger('click')
        await new Promise(resolve => setTimeout(resolve, 20))
        await navigated()

        expect(wrapper.vm.selectedUrl).toEqual(TYPE)
        expect(wrapper.vm.selectedKind).toEqual('Type')
    } finally {
        window.removeEventListener('hashchange', stampHistory)
    }
})

test('Home goes to the overview', async () => {
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`)

    await wrapper.find('[data-testid="graph-home"]').trigger('click')
    await navigated()

    expect(wrapper.find('[data-testid="graph-overview"]').exists()).toBe(true)
})

test('re-selecting the focused node does not stack history entries', async () => {
    const wrapper = await mountAt(`#graph=${encodeURIComponent(ROOT_URL)}`)
    const hash = window.location.hash

    wrapper.vm.selectUrl(ROOT_URL, wrapper.vm.selectedKind)

    expect(window.location.hash).toEqual(hash)
})

async function searchFor(wrapper, text) {
    await wrapper.find('[data-testid="graph-search-input"]').setValue(text)
    await wrapper.find('form').trigger('submit')
    await navigated()
}

function searchHits(wrapper) {
    return wrapper.findAll('[data-testid="graph-search-hit"]').map(hit => hit.find('.node-label').text())
}

test('searches the cloudmap, lists the hits by section, and marks the types found', async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)

    await searchFor(wrapper, 'app')

    expect(window.location.hash).toEqual('#search=app')
    expect(props.searchRecords).toHaveBeenCalledWith('app')
    // a word isn't a key: no exact lookup
    expect(props.findKey).not.toHaveBeenCalled()
    expect(groupLabels(wrapper)).toEqual(['types (1)', 'artifacts (1)'])
    expect(searchHits(wrapper)).toEqual(['The App', 'git://example.com/org/app.git#:unfurl.yaml'])
    expect(props.reportFoundTypes).toHaveBeenLastCalledWith([TYPE])
})

test('a url is also looked up as a key, its record listed once', async () => {
    const key = 'git://example.com/org/app.git#:unfurl.yaml'
    const props = fetchers({findKey: jest.fn(() => Promise.resolve([{section: 'artifacts', key}]))})
    const wrapper = await mountAt('', props)

    await searchFor(wrapper, key)

    expect(props.findKey).toHaveBeenCalledWith(key)
    expect(searchHits(wrapper).filter(label => label == key)).toHaveLength(1)
})

test('a hit opens its card, and Back returns to the search without searching again', async () => {
    window.addEventListener('hashchange', stampHistory)
    try {
        const props = fetchers()
        const wrapper = await mountAt('', props)
        await searchFor(wrapper, 'app')

        await wrapper.findAll('[data-testid="graph-search-hit"]')[0].trigger('click')
        await navigated()
        expect(window.location.hash).toEqual(graphHash(TYPE, 'Type'))
        expect(wrapper.vm.selectedKind).toEqual('Type')
        // leaving the search clears the chart's marks
        expect(props.reportFoundTypes).toHaveBeenLastCalledWith([])

        await wrapper.find('[data-testid="graph-back"]').trigger('click')
        await new Promise(resolve => setTimeout(resolve, 20))
        await navigated()

        expect(searchHits(wrapper)).toHaveLength(2)
        expect(props.searchRecords).toHaveBeenCalledTimes(1)
        expect(props.reportFoundTypes).toHaveBeenLastCalledWith([TYPE])
    } finally {
        window.removeEventListener('hashchange', stampHistory)
    }
})

test("says what the server can't search for, without asking it", async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)

    await searchFor(wrapper, 'a b')

    expect(wrapper.find('[data-testid="graph-search-hint"]').exists()).toBe(true)
    expect(props.searchRecords).not.toHaveBeenCalled()
})

test('says when nothing matches, and when the search fails', async () => {
    const empty = await mountAt('', fetchers({searchRecords: () => Promise.resolve({hits: []})}))
    await searchFor(empty, 'zzzz')
    expect(empty.find('[data-testid="graph-search-empty"]').text()).toContain('zzzz')

    const failing = await mountAt('', fetchers({searchRecords: () => Promise.reject(new Error("can't search for 'x'"))}))
    await searchFor(failing, 'yyyy')
    expect(failing.find('[data-testid="graph-search-error"]').text()).toEqual("can't search for 'x'")
})

test('maximizes the pane over the chart, and restores it', async () => {
    const layout = document.createElement('div')
    layout.id = 'public-cloud-layout'
    document.body.appendChild(layout)
    const resized = jest.fn()
    window.addEventListener('resize', resized)
    try {
        const wrapper = await mountAt('')
        const button = wrapper.find('[data-testid="graph-maximize"]')

        await button.trigger('click')
        expect(layout.classList.contains('pane-maximized')).toBe(true)
        expect(button.find('.gl-icon').attributes('data-name')).toEqual('minimize')
        expect(resized).not.toHaveBeenCalled()

        await button.trigger('click')
        expect(layout.classList.contains('pane-maximized')).toBe(false)
        expect(button.attributes('aria-pressed')).toEqual('false')
        // the chart redraws at its size, having skipped redraws while hidden
        expect(resized).toHaveBeenCalledTimes(1)
    } finally {
        window.removeEventListener('resize', resized)
        layout.remove()
    }
})

// as the rust server answers a bounded walk: the root, a record one hop out,
// and that record's own reference, past the depth, not looked up
const EDGE_ROOT = 'git://example.com/root'
const EDGE = 'git://example.com/edge'
const BEYOND = 'git://example.com/beyond'
function boundedGraph(root, truncated = false) {
    const node = (url, rels) => ({kind: 'Artifact', url, rels})
    if(root == EDGE) {
        return {
            roots: [{url: EDGE, kind: 'Artifact'}],
            sections: {Artifacts: {[EDGE]: node(EDGE, {source: [{url: BEYOND, kind: 'Artifact'}]}), [BEYOND]: node(BEYOND, {})}},
        }
    }
    return {
        roots: [{url: EDGE_ROOT, kind: 'Artifact'}],
        truncated,
        sections: {Artifacts: {
            [EDGE_ROOT]: node(EDGE_ROOT, {source: [{url: EDGE, kind: 'Artifact'}, ...(truncated ? [{url: BEYOND}] : [])]}),
            [EDGE]: node(EDGE, {source: [{url: BEYOND}]}),
        }},
    }
}

test('a record at the edge of the walk is walked again from itself', async () => {
    const fetchGraph = jest.fn(url => Promise.resolve(boundedGraph(url)))
    const wrapper = await mountAt(graphHash(EDGE_ROOT, 'Artifact'), fetchers({fetchGraph}))

    wrapper.vm.selectUrl(EDGE, 'Artifact')
    await navigated()

    expect(fetchGraph).toHaveBeenLastCalledWith(EDGE)
    expect(wrapper.find('.node-state.unloaded').exists()).toBe(false)
})

test("a cut walk says so, and a reference it didn't look up loads when opened", async () => {
    const fetchGraph = jest.fn(url => Promise.resolve(boundedGraph(url, true)))
    const wrapper = await mountAt(graphHash(EDGE_ROOT, 'Artifact'), fetchers({fetchGraph}))

    expect(wrapper.find('[data-testid="graph-truncated"]').exists()).toBe(true)
    const unloaded = wrapper.findAll('.node-row').find(row => row.text().includes(BEYOND))
    expect(unloaded.find('.node-state.unloaded').text()).toEqual('Not loaded')

    await unloaded.trigger('click')
    await navigated()

    expect(fetchGraph).toHaveBeenLastCalledWith(BEYOND)
})

test("a type's parent opens as a Type, though the walk didn't reach it", async () => {
    const fetchGraph = graphFetcher()
    const wrapper = await mountAt(graphHash(TYPE, 'Type'), fetchers({fetchGraph}))
    const parent = wrapper.findAll('.node-row').find(row => row.text().includes('WebApp'))

    expect(parent.classes()).toContain('clickable')
    await parent.trigger('click')
    await navigated()

    expect(window.location.hash).toEqual(graphHash('WebApp', 'Type'))
    expect(fetchGraph).toHaveBeenLastCalledWith('WebApp')
})

test("shows a record's type, which the graph puts on references to it, not on its node", async () => {
    const ART = 'git://example.com/app.git#:ensemble-template.yaml'
    const typed = {
        roots: [{url: ART, kind: 'Artifact', type_refs: [{type: 'cloudmap.artifacts.tosca.ServiceTemplate', constraints: {version: 0.1}}]}],
        sections: {Artifacts: {[ART]: {kind: 'Artifact', url: ART, rels: {}}}},
    }
    const wrapper = await mountAt(graphHash(ART, 'Artifact'), fetchers({fetchGraph: jest.fn(() => Promise.resolve(typed))}))

    // until the record itself is read
    const type = wrapper.find('[data-testid="graph-record-type"]')
    expect(typeLabel(type)).toBe('ServiceTemplate v0.1')
    expect(type.find('.focus-key').text()).toBe('cloudmap.artifacts.tosca.ServiceTemplate')
})

test('shows every field of the record, its type as the badge and its relationships as groups', async () => {
    const SERVICE = 'https://app.example.com'
    const graphForService = {
        roots: [{url: SERVICE, kind: 'Service'}],
        sections: {Services: {[SERVICE]: {kind: 'Service', url: SERVICE, rels: {instantiated_by: [{url: 'git://x#:e.yaml', kind: 'Instantiation'}]}}}},
    }
    const record = {
        type: {'App@example.com/app': {status: 'present'}},
        instantiated_by: {'git://x#:e.yaml': null},
        status: 'ok',
        metadata: {title: 'Our app', topics: ['web', 'blog'], discovery: {applied: {'git://x': ['type']}}},
    }
    const fetchRecord = jest.fn(() => Promise.resolve(record))
    const wrapper = await mountAt(graphHash(SERVICE, 'Service'), fetchers({fetchGraph: jest.fn(() => Promise.resolve(graphForService)), fetchRecord}))

    expect(fetchRecord).toHaveBeenCalledWith('Service', SERVICE)
    // its type, linked to its card, under its key
    const types = wrapper.findAll('[data-testid="graph-record-type"]')
    expect(types.map(typeLabel)).toEqual(['App (present)'])
    expect(types[0].attributes('href')).toBe(graphHash('App@example.com/app', 'Type'))
    const fields = wrapper.findAll('[data-testid="graph-field"]').map(row => [row.find('.field-name').text(), row.find('.field-value, .field-block').text()])
    // its title is above its key, not one of its other fields
    expect(wrapper.find('[data-testid="graph-title"]').text()).toBe('Our app')
    // the type's constraints too: the box above shows only its version and status
    expect(fields.map(([name]) => name)).toEqual(['type.App@example.com/app.status', 'status', 'metadata.topics', 'metadata.discovery'])
    expect(fields[2][1]).toBe('web, blog')
    // deeper than two levels: shown as JSON
    expect(wrapper.findAll('.field-block')).toHaveLength(1)
    // its relationship is a group, not a field; the other fields come last
    expect(groupLabels(wrapper)).toEqual(['instantiated_by (1)', 'other fields (4)'])
})

test('lists each of a record\'s types', async () => {
    const A = 'git://x#:a'
    const graphOfA = {roots: [{url: A, kind: 'Artifact'}], sections: {Artifacts: {[A]: {kind: 'Artifact', url: A, rels: {}}}}}
    const fetchRecord = jest.fn(() => Promise.resolve({type: {'One@x/p': null, 'Two@x/p': {version: '2.0'}}}))
    const wrapper = await mountAt(graphHash(A, 'Artifact'), fetchers({fetchGraph: jest.fn(() => Promise.resolve(graphOfA)), fetchRecord}))

    expect(wrapper.findAll('[data-testid="graph-record-type"]').map(typeLabel)).toEqual(['One', 'Two v2.0'])
})

test("the overview's counts each list their section's records, a page at a time", async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)
    const links = wrapper.findAll('[data-testid="graph-count"]')
    expect(links.map(a => [a.text(), a.attributes('href')])).toEqual([
        ['112 types', '#section=types'], ['74 artifacts', '#section=artifacts'], ['1 service', '#section=services'],
    ])
    expect(wrapper.find('[data-testid="graph-counts"]').text().replace(/\s+/g, ' ')).toBe('This cloudmap holds 112 types, 74 artifacts and 1 service.')

    window.location.hash = '#section=artifacts'
    await navigated()
    expect(wrapper.find('.inspector-title').text()).toBe('Artifacts')
    const rows = () => wrapper.findAll('[data-testid="graph-section-record"] .node-label').map(r => r.text())
    expect(rows()).toEqual(['A', 'git://x#:b'])

    await wrapper.find('[data-testid="graph-section-more"]').trigger('click')
    await flushPromises()
    expect(props.listSection).toHaveBeenLastCalledWith('artifacts', 'git://x#:b')
    expect(rows()).toEqual(['A', 'git://x#:b', 'git://x#:c'])
    expect(wrapper.find('[data-testid="graph-section-more"]').exists()).toBe(false)

    await wrapper.findAll('[data-testid="graph-section-record"]')[0].trigger('click')
    await navigated()
    expect(window.location.hash).toBe(graphHash('git://x#:a', 'Artifact'))
})

test("a type's kind is a chip by its name, not one of its other fields", async () => {
    const fetchRecord = jest.fn(() => Promise.resolve({kind: 'component', name: TYPE, metadata: {title: 'The App'}}))
    const wrapper = await mountAt(graphHash(TYPE, 'Type'), fetchers({fetchRecord}))

    expect(wrapper.find('[data-testid="graph-type-kind"]').text()).toBe('component')
    const fieldNames = wrapper.findAll('[data-testid="graph-field"] .field-name').map(f => f.text())
    expect(fieldNames).toEqual(['name'])
})

test("a built-in cloudmap type opens its card though the cloudmap doesn't record it", async () => {
    const BUILTIN = 'cloudmap.artifacts.InTotoAttestation'
    const fetchGraph = jest.fn(() => Promise.reject(new Error(`Record not found: ${BUILTIN}`)))
    const fetchRecord = jest.fn(() => Promise.reject(new Error(`key '${BUILTIN}' not found`)))
    const wrapper = await mountAt(graphHash(BUILTIN, 'Type'), fetchers({fetchGraph, fetchRecord}))

    expect(wrapper.find('[data-testid="graph-error"]').exists()).toBe(false)
    expect(wrapper.find('.inspector-title').text()).toBe('Type')
    expect(wrapper.find('.focus-key').text()).toBe(BUILTIN)
    expect(wrapper.find('[data-testid="graph-fields"]').exists()).toBe(false)
    // any other name the cloudmap lacks is still an error
    const other = await mountAt(graphHash('Unknown@x/y', 'Type'), fetchers({fetchGraph: jest.fn(() => Promise.reject(new Error('Record not found: Unknown@x/y')))}))
    expect(other.find('[data-testid="graph-error"]').exists()).toBe(true)
})

test('names its types with "type:", and links the other record at the same URL', async () => {
    const ENSEMBLE = 'git://x/dashboard.git#:environments/aws/app/ensemble.yaml'
    const both = {
        roots: [{url: ENSEMBLE, kind: 'Artifact'}, {url: ENSEMBLE, kind: 'Instantiation'}],
        sections: {
            Artifacts: {[ENSEMBLE]: {kind: 'Artifact', url: ENSEMBLE, rels: {}}},
            Instantiations: {[ENSEMBLE]: {kind: 'Instantiation', url: ENSEMBLE, rels: {}}},
        },
    }
    const fetchRecord = jest.fn(() => Promise.resolve({type: {'cloudmap.artifacts.unfurl.Ensemble': null}}))
    const wrapper = await mountAt(graphHash(ENSEMBLE, 'Artifact'), fetchers({fetchGraph: jest.fn(() => Promise.resolve(both)), fetchRecord}))

    expect(wrapper.find('[data-testid="graph-record-type"] .focus-title').text().replace(/\s+/g, ' ')).toBe('type:Ensemble')
    const other = wrapper.find('[data-testid="graph-other-kinds"] a')
    expect(other.text()).toBe('Instantiation')
    expect(other.attributes('href')).toBe(graphHash(ENSEMBLE, 'Instantiation'))
})

test("shows a record's description under its key, and a type's records last", async () => {
    const fetchRecord = jest.fn(() => Promise.resolve({kind: 'component', name: TYPE, metadata: {title: 'The App', description: 'An app.'}}))
    const wrapper = await mountAt(graphHash(TYPE, 'Type'), fetchers({fetchRecord}))

    expect(wrapper.find('[data-testid="graph-description"]').text()).toBe('An app.')
    expect(wrapper.findAll('[data-testid="graph-field"] .field-name').map(f => f.text())).toEqual(['name'])
    expect(groupLabels(wrapper).slice(-2)).toEqual(['other fields (1)', 'records of this type (2)'])
})


const REQS = '/dependencies/implementation_requirements'

test('the advanced search builds a query, shows its request and command, and runs it', async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)
    const builder = wrapper.find('[data-testid="query-builder"]')
    expect(builder.isVisible()).toBe(false)

    await wrapper.find('[data-testid="graph-advanced"]').trigger('click')
    expect(builder.isVisible()).toBe(true)
    expect(wrapper.find('[data-testid="graph-advanced"]').attributes('aria-expanded')).toEqual('true')

    await build(wrapper, {
        ...emptyQuery(),
        kind: 'types',
        conditions: [{path: '/unfurl.tosca.metadata/deployable', op: '=', value: 'true'}],
        groups: [[{path: REQS, op: 'missing', value: ''}, {path: REQS, op: ':>', value: 'unfurl.relationships.ConnectsTo.AWSAccount'}]],
    })
    await wrapper.find('[data-testid="graph-search-input"]').setValue('postgres')
    const request = `/cloudmap?kind=types&filter=/unfurl.tosca.metadata/deployable=true&any=!${REQS},${REQS}:>["unfurl.relationships.ConnectsTo.AWSAccount"]&text=postgres`
    expect(wrapper.find('[data-testid="query-request"]').text()).toEqual(request)
    expect(wrapper.find('[data-testid="query-command"]').text()).toContain('unfurl search \\\n  --kind types')

    await wrapper.find('form').trigger('submit')
    await navigated()

    expect(window.location.hash.startsWith('#query?kind=types&filter=')).toBe(true)
    expect(props.searchRecords).not.toHaveBeenCalled()
    expect(props.queryRecords).toHaveBeenCalledWith([
        ['kind', 'types'],
        ['filter', '/unfurl.tosca.metadata/deployable=true'],
        ['any', `!${REQS},${REQS}:>["unfurl.relationships.ConnectsTo.AWSAccount"]`],
        ['text', 'postgres'],
    ], undefined)
    expect(searchHits(wrapper)).toEqual(['A'])
    expect(props.reportFoundTypes).toHaveBeenLastCalledWith(['A@x'])

    await wrapper.find('[data-testid="graph-search-more"]').trigger('click')
    await navigated()
    expect(props.queryRecords).toHaveBeenLastCalledWith(expect.any(Array), 'A@x')
    expect(searchHits(wrapper)).toEqual(['A', 'B'])
})

test('a condition row adds a filter; one that only checks a path adds exists=', async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)
    await wrapper.find('[data-testid="graph-advanced"]').trigger('click')

    await wrapper.find('[data-testid="query-kind"]').setValue('artifacts')
    await wrapper.find('[data-testid="query-add-condition"]').trigger('click')
    await wrapper.find('[data-testid="query-add-condition"]').trigger('click')
    const [first, second] = wrapper.findAll('[data-testid="query-condition"]')
    await first.find('.combobox').setValue('/metadata/title')
    await first.find('input.qb-value').setValue('My app')
    await second.find('.combobox').setValue('/dependencies')
    await second.find('select').setValue('exists')
    expect(second.find('input.qb-value').attributes('disabled')).toBeDefined()

    expect(wrapper.find('[data-testid="query-request"]').text())
        .toEqual('/cloudmap?kind=artifacts&filter=/metadata/title=My%20app&exists=/dependencies')
})

test("says what's missing rather than running an empty query", async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)
    await wrapper.find('[data-testid="graph-advanced"]').trigger('click')
    await wrapper.find('form').trigger('submit')
    await navigated()

    expect(wrapper.find('[data-testid="graph-search-hint"]').text()).toContain('Choose a kind')
    expect(props.queryRecords).not.toHaveBeenCalled()
})

test("a link's query opens the builder showing it, and runs", async () => {
    const props = fetchers()
    const wrapper = await mountAt('#query?kind=services&type=WebApp@x&any=!/status,/status=ok&text=shop', props)

    expect(wrapper.find('[data-testid="query-builder"]').isVisible()).toBe(true)
    expect(wrapper.find('[data-testid="query-kind"]').element.value).toEqual('services')
    expect(wrapper.findAll('[data-testid="query-term"]')).toHaveLength(2)
    expect(wrapper.find('[data-testid="graph-search-input"]').element.value).toEqual('shop')
    expect(wrapper.find('[data-testid="query-request"]').text()).toEqual('/cloudmap?kind=services&type=WebApp@x&any=!/status,/status=ok&text=shop')
    expect(props.queryRecords).toHaveBeenCalledTimes(1)

    // opening a result folds the builder away
    await wrapper.findAll('[data-testid="graph-search-hit"]')[0].trigger('click')
    await navigated()
    expect(wrapper.find('[data-testid="query-builder"]').isVisible()).toBe(false)
})

test("a query the builder can't show still runs, and says so", async () => {
    const props = fetchers()
    const wrapper = await mountAt('#query?kind=types&follow=1', props)

    expect(wrapper.find('[data-testid="query-builder-note"]').text()).toContain('follow=')
    expect(props.queryRecords).toHaveBeenCalledWith([['kind', 'types'], ['follow', '1']], undefined)
})

test("shows the server's message when it refuses a query", async () => {
    const props = fetchers({queryRecords: () => Promise.reject(new Error("filter '/a<:x': unexpected 'x'"))})
    const wrapper = await mountAt('#query?filter=/a<:x', props)

    expect(wrapper.find('[data-testid="graph-search-error"]').text()).toEqual("filter '/a<:x': unexpected 'x'")
})

test("the note about a query the builder couldn't show goes once it shows the search", async () => {
    const props = fetchers()
    const wrapper = await mountAt('#query?kind=types&follow=1', props)
    expect(wrapper.find('[data-testid="query-builder-note"]').exists()).toBe(true)
    // the builder doesn't keep a query unrelated to the link's
    expect(wrapper.find('[data-testid="query-kind"]').element.value).toEqual('')

    await wrapper.find('[data-testid="query-kind"]').setValue('types')
    await wrapper.find('form').trigger('submit')
    await navigated()

    expect(window.location.hash).toEqual('#query?kind=types')
    expect(wrapper.find('[data-testid="query-builder-note"]').exists()).toBe(false)
})

test('asks for the value a row compares with, rather than matching only empty strings', async () => {
    const props = fetchers()
    const wrapper = await mountAt('', props)
    await wrapper.find('[data-testid="graph-advanced"]').trigger('click')
    await build(wrapper, {...emptyQuery(), kind: 'instantiations', conditions: [{path: '/source', op: '=', value: ''}]})
    await wrapper.find('form').trigger('submit')
    await navigated()

    expect(wrapper.find('[data-testid="graph-search-hint"]').text()).toEqual('Enter a value for /source, or remove its row')
    expect(props.queryRecords).not.toHaveBeenCalled()
})


const SERVICE = 'https://discourse.example.com'
const ENSEMBLE = 'git://example.com/dashboard.git#:environments/aws/discourse/ensemble.yaml'
const SERVICE_GRAPH = {
    roots: [{url: SERVICE, kind: 'Service'}],
    sections: {
        Services: {[SERVICE]: {kind: 'Service', url: SERVICE, rels: {instantiated_by: [
            {kind: 'Artifact', url: ENSEMBLE, type_refs: [{type: 'cloudmap.artifacts.unfurl.Ensemble'}]},
            {kind: 'Instantiation', url: ENSEMBLE, type_refs: [{type: 'cloudmap.artifacts.unfurl.Ensemble'}]},
        ]}}},
    },
}

test("a url that's several records' is listed once, as the kind the relationship names", async () => {
    const props = fetchers({fetchGraph: jest.fn(() => Promise.resolve(SERVICE_GRAPH))})
    const wrapper = await mountAt(graphHash(SERVICE, 'Service'), props)

    expect(groupLabels(wrapper)).toContain('instantiated_by (1)')
    await wrapper.findAll('.node-row.clickable').filter(row => row.text().includes(ENSEMBLE))[0].trigger('click')
    await navigated()
    expect(window.location.hash).toEqual(graphHash(ENSEMBLE, 'Instantiation'))
})

test("a type's constraints are listed with the other fields", async () => {
    const record = {
        instantiated_by: {[ENSEMBLE]: null},
        type: {'DiscourseApp@x': {status: 'present'}},
    }
    const props = fetchers({
        fetchGraph: jest.fn(() => Promise.resolve(SERVICE_GRAPH)),
        fetchRecord: jest.fn(() => Promise.resolve(record)),
    })
    const wrapper = await mountAt(graphHash(SERVICE, 'Service'), props)

    const fields = wrapper.findAll('[data-testid="graph-field"]').map(field => [field.find('.field-name').text(), field.find('.field-value').text()])
    expect(fields).toEqual([['type.DiscourseApp@x.status', 'present']])
})

test("a type named without constraints isn't repeated in the fields", async () => {
    const props = fetchers({
        fetchGraph: jest.fn(() => Promise.resolve(SERVICE_GRAPH)),
        fetchRecord: jest.fn(() => Promise.resolve({type: {'DiscourseApp@x': null}, status: 'ok'})),
    })
    const wrapper = await mountAt(graphHash(SERVICE, 'Service'), props)

    expect(wrapper.findAll('[data-testid="graph-field"] .field-name').map(name => name.text())).toEqual(['status'])
})


test('remembers the searches run, newest first, as links that run them again', async () => {
    const props = fetchers()
    const wrapper = await mountAt('#query?kind=types', props)
    expect(wrapper.findAll('[data-testid="query-recent-item"]').map(item => item.text())).toEqual(['kind=types'])

    window.location.hash = '#query?kind=services'
    await navigated()
    window.location.hash = '#query?kind=types'
    await navigated()
    const items = wrapper.findAll('[data-testid="query-recent-item"]')
    expect(items.map(item => item.text())).toEqual(['kind=types', 'kind=services'])
    expect(items[1].attributes('href')).toEqual('#query?kind=services')

    // another page, later
    const again = await mountAt('', fetchers())
    expect(again.findAll('[data-testid="query-recent-item"]')).toHaveLength(2)

    // a text search too
    await searchFor(again, 'postgres')
    expect(again.findAll('[data-testid="query-recent-item"]').map(item => item.text())).toEqual(['“postgres”', 'kind=types', 'kind=services'])
    expect(again.find('[data-testid="query-recent-item"]').attributes('href')).toEqual('#search=postgres')

    // a long one is cut in its middle; its title has it whole
    window.location.hash = '#query?kind=types&filter=/name<:["PostgresDB@unfurl.cloud/onecommons/std:generic_types"]'
    await navigated()
    const long = again.find('[data-testid="query-recent-item"]')
    expect(long.text()).toMatch(/^kind=types&filter=.*….*generic_types"\]$/)
    expect(long.attributes('title')).toEqual('kind=types&filter=/name<:["PostgresDB@unfurl.cloud/onecommons/std:generic_types"]')

    await again.find('[data-testid="query-recent-clear"]').trigger('click')
    expect(again.find('[data-testid="query-recent"]').exists()).toBe(false)
    expect(localStorage.getItem('uc-cloud-recent-queries')).toBeNull()
})
