import {fetchGraph, fetchInstantiations, INSTANTIATIONS_PAGE_SIZE} from './graph-data'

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

    expect(global.fetch.mock.calls[0][0]).toMatch(/^\/graph\?/)
})

test('asks /graph for the url, encoded', async () => {
    respond({roots: [{url: 'git://x#:a b', kind: 'Artifact'}]})

    const graph = await fetchGraph('git://x#:a b')

    expect(requested().pathname).toEqual('/services/unfurl-server/graph')
    expect(requested().searchParams.get('url')).toEqual('git://x#:a b')
    expect(graph.roots[0].kind).toEqual('Artifact')
})

test("reports the server's message for a record it cannot find", async () => {
    respond({code: 'NOT_FOUND', message: 'no record at git://x'}, 404)

    await expect(fetchGraph('git://x')).rejects.toThrow('no record at git://x')
})

test('lists one page of instantiation keys', async () => {
    respond({result: {instantiations: {a: {$key: 'a'}, b: {$key: 'b'}}}, next_page_token: 'after-b'})

    const page = await fetchInstantiations()

    expect(page).toEqual({keys: ['a', 'b'], nextPageToken: 'after-b'})
    const params = requested().searchParams
    expect(requested().pathname).toEqual('/services/unfurl-server/cloudmap')
    expect(params.get('kind')).toEqual('instantiations')
    expect(params.get('select')).toEqual('$key')
    expect(params.get('limit')).toEqual(String(INSTANTIATIONS_PAGE_SIZE))
    expect(params.has('page_token')).toBe(false)
})

test('passes the page token back and finds no keys in an empty cloudmap', async () => {
    respond({result: {}})

    const page = await fetchInstantiations('after-b')

    expect(requested().searchParams.get('page_token')).toEqual('after-b')
    expect(page).toEqual({keys: [], nextPageToken: undefined})
})
