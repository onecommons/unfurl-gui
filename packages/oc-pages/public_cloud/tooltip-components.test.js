// A blueprint's tooltip lists the dependencies of the artifact defining it,
// read in one walk from its type (cloudmap-catalog.ts fetchComponents)
import {fetchComponents, cloudmapTypeToResourceType} from './cloudmap-catalog'

const SOURCE = 'git://unfurl.cloud/onecommons/blueprints/baserow.git#:ensemble-template.yaml%23spec/service_template'
const BASEROW = 'Baserow@unfurl.cloud/onecommons/blueprints/baserow'
const mockQueries = []

// what /cloudmap?kind=types&key=<type>&rels=source/dependencies returns: the
// type, then its source artifact and the dependency types it names
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getCloudmap: query => {
        mockQueries.push(query)
        return Promise.resolve({
            result: {types: {}},
            followed: {
                artifacts: {[SOURCE]: {dependencies: {
                    aws: {'unfurl.relationships.ConnectsTo.AWSAccount': null},
                    mail: {'SMTPServer@unfurl.cloud/onecommons/std:generic_types': null},
                }}},
                types: {'unfurl.relationships.ConnectsTo.AWSAccount': {
                    name: 'unfurl.relationships.ConnectsTo.AWSAccount', kind: 'component',
                    metadata: {title: 'AWS Account', thumbnail_url: 'https://example.com/aws.svg'},
                }},
            },
        })
    },
}))

function baserow(source = SOURCE) {
    return cloudmapTypeToResourceType(BASEROW, {name: BASEROW, kind: 'component', ...(source ? {source} : {})})
}

test('lists the source artifact\'s dependencies, with what the cloudmap knows of each', async () => {
    const components = await fetchComponents(baserow())
    expect(components.map(c => [c.name, c.title, c.icon])).toEqual([
        ['unfurl.relationships.ConnectsTo.AWSAccount', 'AWS Account', 'https://example.com/aws.svg'],
        // no record of it: named by its local name
        ['SMTPServer@unfurl.cloud/onecommons/std:generic_types', 'SMTPServer', undefined],
    ])
    const params = new URLSearchParams(mockQueries[0].join('&'))
    expect(params.get('key')).toBe(BASEROW)
    expect(params.get('rels')).toBe('source/dependencies')
    // the artifact's dependencies survive the projection
    expect(params.get('select').split(',')).toContain('/dependencies')
})

test('asks once per type', async () => {
    const before = mockQueries.length
    await fetchComponents(baserow())
    expect(mockQueries.length).toBe(before)
})

test('a type without a source has none, and asks nothing', async () => {
    const before = mockQueries.length
    expect(await fetchComponents(baserow(''))).toEqual([])
    expect(mockQueries.length).toBe(before)
})
