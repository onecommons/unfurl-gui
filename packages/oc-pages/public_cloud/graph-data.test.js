// The cloud graph inspector's reads (graph-data.ts): each goes to the page's
// cloudmap through getFromCloudmap, which adds its project, branch and file
import {fetchGraph, fetchRecord, fetchSectionCounts, findKey, isUnloaded, looksLikeKey, queryRecords, searchable, searchRecords, suggestTypes} from './graph-data'

let mockAnswer
const mockRequests = []
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getFromCloudmap: (endpoint, query) => {
        const params = new URLSearchParams(query.join('&'))
        mockRequests.push({endpoint, params})
        return mockAnswer(endpoint, params)
    },
}))

function respond(body) {
    mockAnswer = () => Promise.resolve(body)
}

function requested(index = 0) {
    return mockRequests[index]
}

beforeEach(() => {
    mockRequests.length = 0
})

test('asks /cloudmap/graph for the url, encoded, for a bounded walk', async () => {
    respond({roots: [{url: 'git://x#:a b', kind: 'Artifact'}]})

    const graph = await fetchGraph('git://x#:a b')

    expect(requested().endpoint).toEqual('/cloudmap/graph')
    expect(requested().params.get('url')).toEqual('git://x#:a b')
    // the python server ignores it and walks it all
    expect(requested().params.get('depth')).toEqual('2')
    expect(graph.roots[0].kind).toEqual('Artifact')
})

test("reports the server's message for a record it cannot find", async () => {
    mockAnswer = () => Promise.reject(new Error('no record at git://x'))

    await expect(fetchGraph('git://x')).rejects.toThrow('no record at git://x')
})

test('a page without a cloudmap gets an empty graph', async () => {
    respond({})

    expect(await fetchGraph('git://x')).toEqual({})
})

test('counts the records in each section, in one request', async () => {
    respond({groups: {types: {count: 112}, services: {count: 1}}, meta: {group_by: '$kind'}, total: 113})

    const counts = await fetchSectionCounts()

    expect(counts).toEqual({types: 112, services: 1})
    expect(requested().endpoint).toEqual('/cloudmap/facets')
    expect(requested().params.get('group_by')).toEqual('$kind')
})

test('searches every section for text, a page at a time', async () => {
    respond({result: {types: {T: {$key: 'T', metadata: {title: 'The T'}}}, artifacts: {a: {$key: 'a'}}}, next_page_token: 'after-a'})

    const page = await searchRecords('baserow', 'before')

    expect(page).toEqual({hits: [{section: 'types', key: 'T', title: 'The T'}, {section: 'artifacts', key: 'a'}], nextPageToken: 'after-a'})
    expect(requested().endpoint).toEqual('/cloudmap')
    expect(requested().params.get('text')).toEqual('baserow')
    expect(requested().params.has('kind')).toBe(false)
    expect(requested().params.get('page_token')).toEqual('before')
})

test('looks a key up in every section, in one request', async () => {
    const key = 'git://example.com/app.git'
    respond({result: {repositories: {[key]: {$key: key}}, artifacts: {}}})

    expect(await findKey(key)).toEqual([{section: 'repositories', key}])
    expect(mockRequests).toHaveLength(1)
    expect(requested().params.get('key')).toEqual(key)
    expect(requested().params.has('kind')).toBe(false)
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

test('a reference the walk did not look up has a url and nothing else', () => {
    expect(isUnloaded({url: 'git://x', type_refs: []})).toBe(true)
    expect(isUnloaded({url: 'git://x', kind: 'Artifact'})).toBe(false)
    expect(isUnloaded({url: 'git://x', missing: true})).toBe(false)
    expect(isUnloaded('SomeType')).toBe(false)
})

test("reads a record itself from its kind's section", async () => {
    respond({result: {artifacts: {'git://x#:a': {type: {T: null}}}}})

    expect(await fetchRecord('Artifact', 'git://x#:a')).toEqual({type: {T: null}})
    expect(requested().params.get('kind')).toBe('artifacts')
    expect(requested().params.get('key')).toBe('git://x#:a')
    expect(await fetchRecord('Unknown', 'k')).toBeUndefined()
})

test("an advanced search sends its parameters as given, repeated ones too, a page at a time", async () => {
    respond({result: {types: {'A@x': {metadata: {title: 'A'}}}}, next_page_token: 'A@x'})

    const page = await queryRecords([['kind', 'types'], ['filter', '/a=b&c'], ['filter', '!/d']], 'tok en')

    const {params} = requested()
    expect(params.getAll('filter')).toEqual(['/a=b&c', '!/d'])
    expect(params.get('kind')).toEqual('types')
    expect(params.get('page_token')).toEqual('tok en')
    expect(params.get('limit')).toEqual('50')
    expect(page).toEqual({hits: [{section: 'types', key: 'A@x', title: 'A'}], nextPageToken: 'A@x'})
})

test("the type box's suggestions: types by text, with their titles", async () => {
    respond({result: {types: {'PostgresDB@x': {metadata: {title: 'PostgresDB'}}, 'Pg@x': {}}}})

    expect(await suggestTypes('postgres')).toEqual([{name: 'PostgresDB@x', title: 'PostgresDB'}, {name: 'Pg@x', title: ''}])
    const {params} = requested()
    expect(params.get('kind')).toEqual('types')
    expect(params.get('text')).toEqual('postgres')
    expect(params.get('limit')).toEqual('10')

    // too short for the server's text search: nothing asked
    expect(await suggestTypes('po')).toEqual([])
    expect(mockRequests).toHaveLength(1)
})

test('an advanced search encodes parameter names as well as values', async () => {
    respond({result: {}})
    await queryRecords([['a&kind', 'x y']])
    const {params} = requested()
    expect(params.get('a&kind')).toEqual('x y')
    expect(params.get('kind')).toBeNull()
})
