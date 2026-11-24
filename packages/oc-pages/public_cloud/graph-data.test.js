import {fetchGraph, fetchSectionCounts} from './graph-data'

let mockBase
jest.mock('oc_vue_shared/storage-keys', () => ({
    get DEFAULT_UNFURL_SERVER_URL() { return mockBase },
    unfurlServerUrlOverride: () => undefined,
}))

// jsdom has no Response; this is all getJson reads of one
function respond(body, status = 200) {
    const response = {ok: status < 400, status, statusText: '', json: () => Promise.resolve(body)}
    global.fetch = jest.fn(() => Promise.resolve(response))
}

function requested() {
    return new URL(global.fetch.mock.calls[0][0], 'http://page.test')
}

beforeEach(() => {
    mockBase = '/services/unfurl-server'
})

test("standalone's '/' base stays on the page's own host", async () => {
    mockBase = '/'
    respond({roots: [], sections: {}})

    await fetchGraph('git://x')

    expect(global.fetch.mock.calls[0][0]).toMatch(/^\/cloudmap\/graph\?/)
})

test('asks /cloudmap/graph for the url, encoded', async () => {
    respond({roots: [{url: 'git://x#:a b', kind: 'Artifact'}]})

    const graph = await fetchGraph('git://x#:a b')

    expect(requested().pathname).toEqual('/services/unfurl-server/cloudmap/graph')
    expect(requested().searchParams.get('url')).toEqual('git://x#:a b')
    expect(graph.roots[0].kind).toEqual('Artifact')
})

test("reports the server's message for a record it cannot find", async () => {
    respond({code: 'NOT_FOUND', message: 'no record at git://x'}, 404)

    await expect(fetchGraph('git://x')).rejects.toThrow('no record at git://x')
})

test('counts the records in each section, in one request', async () => {
    respond({groups: {types: {count: 112}, services: {count: 1}}, meta: {group_by: '$kind'}, total: 113})

    const counts = await fetchSectionCounts()

    expect(counts).toEqual({types: 112, services: 1})
    expect(requested().pathname).toEqual('/services/unfurl-server/cloudmap/facets')
    expect(requested().searchParams.get('group_by')).toEqual('$kind')
})
