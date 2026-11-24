// The records a type's card lists (cloudmap-catalog.ts fetchTypeRecords) and
// the type's own record (fetchTypeRecord)
import {fetchTypeRecord, fetchTypeRecords} from './cloudmap-catalog'

const mockQueries = []
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getCloudmap: query => {
        mockQueries.push(new URLSearchParams(query.join('&')))
        return Promise.resolve({
            result: {
                services: {'https://discourse.example.com': {$key: 'https://discourse.example.com', metadata: {title: 'Our forum'}}},
                instantiations: {'git://example.com/dash.git#:ensemble.yaml': {$key: 'git://example.com/dash.git#:ensemble.yaml'}},
                types: {[DISCOURSE]: {metadata: {title: 'Discourse'}}},
            },
            next_page_token: 'after',
        })
    },
}))

const DISCOURSE = 'DiscourseApp@unfurl.cloud/onecommons/blueprints/discourse'

beforeEach(() => { mockQueries.length = 0 })

test('asks for the records of the type and its subtypes, in every section', async () => {
    const page = await fetchTypeRecords(DISCOURSE, 'before')
    const params = mockQueries[0]
    expect(params.get('type')).toBe(DISCOURSE)
    expect(params.has('kind')).toBe(false)
    expect(params.get('page_token')).toBe('before')
    expect(page.nextPageToken).toBe('after')
    expect(page.records.slice(0, 2)).toEqual([
        {section: 'services', key: 'https://discourse.example.com', title: 'Our forum', description: undefined},
        {section: 'instantiations', key: 'git://example.com/dash.git#:ensemble.yaml', title: undefined, description: undefined},
    ])
})

test("reads the type's own record, for its title", async () => {
    expect(await fetchTypeRecord(DISCOURSE)).toEqual({section: 'types', key: DISCOURSE, title: 'Discourse', description: undefined})
    expect(mockQueries[0].get('kind')).toBe('types')
    expect(mockQueries[0].get('key')).toBe(DISCOURSE)
})
