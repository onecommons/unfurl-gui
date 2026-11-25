import {fetchGraph, fetchSectionCounts, findKey, looksLikeKey, searchable, searchRecords, SEARCH_SECTIONS} from './graph-data'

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

test('searches every section for text, a page at a time', async () => {
    respond({result: {types: {T: {$key: 'T', metadata: {title: 'The T'}}}, artifacts: {a: {$key: 'a'}}}, next_page_token: 'after-a'})

    const page = await searchRecords('baserow', 'before')

    expect(page).toEqual({hits: [{section: 'types', key: 'T', title: 'The T'}, {section: 'artifacts', key: 'a'}], nextPageToken: 'after-a'})
    const params = requested().searchParams
    expect(params.get('text')).toEqual('baserow')
    expect(params.has('kind')).toBe(false)
    expect(params.get('page_token')).toEqual('before')
})

test("looks a key up in each section, a section without it answering 404", async () => {
    const key = 'git://example.com/app.git'
    global.fetch = jest.fn(url => {
        const kind = new URL(url, 'http://page.test').searchParams.get('kind')
        const found = kind == 'repositories'
        return Promise.resolve({
            ok: found, status: found ? 200 : 404, statusText: '',
            json: () => Promise.resolve(found ? {result: {repositories: {[key]: {$key: key}}}} : {code: 'NOT_FOUND'}),
        })
    })

    expect(await findKey(key)).toEqual([{section: 'repositories', key}])
    const asked = global.fetch.mock.calls.map(([url]) => new URL(url, 'http://page.test').searchParams)
    expect(asked.map(params => params.get('kind')).sort()).toEqual([...SEARCH_SECTIONS].sort())
    expect(asked.every(params => params.get('key') == key)).toBe(true)
})

test('what the server can search for, and what reads as a key', () => {
    expect(searchable('baserow')).toBe(true)
    expect(searchable('a-b')).toBe(false)
    expect(looksLikeKey('git://example.com/app.git')).toBe(true)
    expect(looksLikeKey('pkg:oci/nginx')).toBe(true)
    expect(looksLikeKey('App@example.com/org/app')).toBe(true)
    expect(looksLikeKey('baserow')).toBe(false)
    expect(looksLikeKey('two words')).toBe(false)
})
