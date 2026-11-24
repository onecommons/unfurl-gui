// /cloud's capped load (cloudmap-catalog.ts getCappedCatalog, fetchCircleTypes),
// against an in-memory cloud server holding the analyzed std types
import fixture from './cloud-catalog-parity.fixture.json'
import {getCappedCatalog, fetchCircleTypes, SELF_HOSTED} from './cloudmap-catalog'

const RECORDS = fixture.cloudmapTypes
const PROVIDERS = 'implementation_requirements'
const MISSING = '$missing'
let mockRequests = []

const deployable = Object.keys(RECORDS).sort()
    .filter(k => RECORDS[k]['unfurl.tosca.metadata']?.deployable === true && RECORDS[k].metadata?.topics?.length)

function providersOf(record) {
    return Object.keys(record.dependencies?.[PROVIDERS] || {})
}

function expectDeployableQuery(params) {
    expect(params.get('kind')).toBe('types')
    expect(params.getAll('exists')).toEqual(['/metadata/topics'])
    expect(params.getAll('filter')[0]).toBe('/unfurl.tosca.metadata/deployable=true')
}

// what /cloudmap/facets does with group_by topics, a providers facet, sample and missing
function mockFacets(query) {
    const params = new URLSearchParams(query.join('&'))
    mockRequests.push(['facets', params])
    expectDeployableQuery(params)
    expect(params.get('group_by')).toBe('/metadata/topics')
    expect(params.getAll('facet')).toEqual([`/dependencies/${PROVIDERS}`])
    expect(params.get('missing')).toBe('true')
    const n = Number(params.get('sample'))
    const groups = {}
    for(const key of deployable) {
        const record = RECORDS[key]
        for(const topic of record.metadata.topics) {
            const group = groups[topic] ||= {count: 0, facets: [{}], samples: [{}]}
            group.count++
            const values = providersOf(record).length ? providersOf(record) : [MISSING]
            for(const value of values) {
                group.facets[0][value] = (group.facets[0][value] || 0) + 1
                const sample = (group.samples[0][value] ||= {types: {}}).types
                if(Object.keys(sample).length < n) sample[key] = record
            }
        }
    }
    return Promise.resolve({groups})
}

// /cloudmap with one more filter, on the category: what a circle's list reads
function mockCloudmap(query) {
    const params = new URLSearchParams(query.join('&'))
    mockRequests.push(['cloudmap', params])
    expectDeployableQuery(params)
    const topic = JSON.parse(params.getAll('filter')[1].replace('/metadata/topics=', ''))
    const keys = deployable.filter(k => RECORDS[k].metadata.topics.includes(topic))
    const after = params.get('page_token')
    const start = after ? keys.indexOf(after) + 1 : 0
    const page = keys.slice(start, start + Number(params.get('limit')))
    return Promise.resolve({
        result: {types: Object.fromEntries(page.map(k => [k, RECORDS[k]]))},
        ...(start + page.length < keys.length ? {next_page_token: page[page.length - 1]} : {}),
    })
}

// plain functions: the jest config resets a jest.fn's implementation per test
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getCloudmapFacets: (...args) => mockFacets(...args),
    getCloudmap: (...args) => mockCloudmap(...args),
}))

function circleOf(type) {
    return `${type.metadata.category}/${type.implementation_requirements[0] || SELF_HOSTED}`
}

beforeEach(() => { mockRequests = [] })

test('draws every deployable type, from one request, when no circle overflows', async () => {
    const catalog = await getCappedCatalog(100)
    expect(Object.keys(catalog.ResourceType).sort()).toEqual(deployable.map(k => RECORDS[k].name).sort())
    expect(catalog.more).toEqual([])
    expect(mockRequests.map(([kind]) => kind)).toEqual(['facets'])
})

test('draws at most N per circle and counts the rest', async () => {
    const catalog = await getCappedCatalog(1)
    expect(mockRequests[0][1].get('sample')).toBe('1')
    const shown = {}
    for(const type of Object.values(catalog.ResourceType)) shown[circleOf(type)] = (shown[circleOf(type)] || 0) + 1
    expect(Math.max(...Object.values(shown))).toBe(1)
    // every deployable type is either drawn or counted under "+K more"
    const counted = catalog.more.reduce((sum, m) => sum + m.count, 0)
    expect(Object.keys(catalog.ResourceType).length + counted).toBe(deployable.length)
    expect(catalog.more.some(m => m.cloud == SELF_HOSTED)).toBe(true)
})

test("a circle's list is every type of it, Self-Hosted included", async () => {
    for(const cloud of [SELF_HOSTED, 'unfurl.relationships.ConnectsTo.AWSAccount']) {
        const expected = deployable.map(k => RECORDS[k]).filter(r => r.metadata.topics[0] == 'Database' && (cloud == SELF_HOSTED
            ? !providersOf(r).length
            : providersOf(r)[0] == cloud))
        const types = await fetchCircleTypes('Database', cloud)
        expect(types.map(t => t.name).sort()).toEqual(expected.map(r => r.name).sort())
        expect(expected.length).toBeGreaterThan(1)
    }
    // the category is quoted, so a title with a comma or "=" stays one term
    expect(mockRequests[0][1].getAll('filter')[1]).toBe('/metadata/topics="Database"')
})

test('a cloudmap with no deployable types gives null, for the /types fallback', async () => {
    const empty = deployable.splice(0)
    try {
        expect(await getCappedCatalog()).toBeNull()
    } finally {
        deployable.push(...empty)
    }
})
