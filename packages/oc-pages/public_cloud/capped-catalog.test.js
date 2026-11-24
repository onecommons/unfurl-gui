// /cloud's capped load (cloudmap-catalog.ts getCappedCatalog), against an
// in-memory cloud server holding the analyzed std types
import fixture from './cloud-catalog-parity.fixture.json'
import {getCappedCatalog, circleTypes, SELF_HOSTED} from './cloudmap-catalog'

const RECORDS = fixture.cloudmapTypes
const PROVIDERS = 'implementation_requirements'
let mockRequests = 0

// what the server's filter, exists and paging do with the query the catalog sends
function mockCloudmapServer(query) {
    mockRequests++
    const params = new URLSearchParams(query.join('&'))
    expect(params.getAll('filter')).toEqual(['/unfurl.tosca.metadata/deployable=true'])
    expect(params.getAll('exists')).toEqual(['/metadata/topics'])
    const keys = Object.keys(RECORDS).sort()
        .filter(k => RECORDS[k]['unfurl.tosca.metadata']?.deployable === true && RECORDS[k].metadata?.topics?.length)
    const after = params.get('page_token')
    const start = after ? keys.indexOf(after) + 1 : 0
    const limit = Number(params.get('limit'))
    const page = keys.slice(start, start + limit)
    return Promise.resolve({
        result: {types: Object.fromEntries(page.map(k => [k, RECORDS[k]]))},
        ...(start + limit < keys.length ? {next_page_token: page[page.length - 1]} : {}),
    })
}

// plain functions: the jest config resets a jest.fn's implementation per test
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getCloudmap: (...args) => mockCloudmapServer(...args),
    fetchCloudmapTypes: () => Promise.resolve({}),
}))

function circleOf(type) {
    return `${type.metadata.category}/${type.implementation_requirements[0] || SELF_HOSTED}`
}

const deployable = Object.values(RECORDS).filter(r => r['unfurl.tosca.metadata']?.deployable && r.metadata?.topics)

beforeEach(() => { mockRequests = 0 })

test('draws every deployable type, from one request, when no circle overflows', async () => {
    const catalog = await getCappedCatalog(100)
    expect(Object.keys(catalog.ResourceType).sort()).toEqual(deployable.map(r => r.name).sort())
    expect(catalog.more).toEqual([])
    expect(mockRequests).toBe(1)
})

test('draws at most N per circle and counts the rest', async () => {
    const catalog = await getCappedCatalog(1)
    const shown = {}
    for(const type of Object.values(catalog.ResourceType)) shown[circleOf(type)] = (shown[circleOf(type)] || 0) + 1
    expect(Math.max(...Object.values(shown))).toBe(1)
    // every deployable type is either drawn or counted under "+K more"
    const counted = catalog.more.reduce((sum, m) => sum + m.count, 0)
    expect(Object.keys(catalog.ResourceType).length + counted).toBe(deployable.length)
    expect(catalog.more.some(m => m.cloud == SELF_HOSTED)).toBe(true)
})

test('a circle\'s list is every type of it, Self-Hosted included', async () => {
    await getCappedCatalog(1)
    for(const cloud of [SELF_HOSTED, 'unfurl.relationships.ConnectsTo.AWSAccount']) {
        const expected = deployable.filter(r => r.metadata.topics[0] == 'Database' && (cloud == SELF_HOSTED
            ? !Object.keys(r.dependencies?.[PROVIDERS] || {}).length
            : Object.keys(r.dependencies?.[PROVIDERS] || {})[0] == cloud))
        expect(circleTypes('Database', cloud).map(t => t.name).sort()).toEqual(expected.map(r => r.name).sort())
        expect(expected.length).toBeGreaterThan(1)
    }
})
