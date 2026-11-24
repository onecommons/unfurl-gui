// /cloud draws the types a user deploys: the cloudmap records which
// (unfurl.tosca.metadata.deployable); a /types export, which doesn't, keeps
// the connect test (formatted-data.js isUndeployable)
import getFormattedData from './formatted-data'
import getData from './raw-data'
import {cloudmapTypeToResourceType} from './cloudmap-catalog'

jest.mock('./raw-data', () => ({__esModule: true, default: jest.fn()}))
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({}))

const STD = 'unfurl.cloud/onecommons/std:generic_types'

// a type record as the analyzer writes it
function record(name, topic, deployable) {
    return cloudmapTypeToResourceType(name, {
        name,
        kind: 'component',
        extends: [name],
        metadata: {topics: [topic]},
        'unfurl.tosca.metadata': {implementations: ['create'], deployable},
    })
}

async function drawnFrom(types) {
    jest.spyOn(console, 'log').mockImplementation(() => {})
    getData.mockResolvedValue({
        ResourceType: Object.fromEntries(types.map(t => [t.name, t])),
        Overview: {categories: {}, documentation_url_template: ''},
    })
    return (await getFormattedData()).map(entry => entry.type.name).sort()
}

test('draws what the cloudmap records as deployable', async () => {
    expect(await drawnFrom([
        // what a blueprint extends
        record(`ContainerApp@${STD}`, 'Application', false),
        record('Baserow@unfurl.cloud/onecommons/blueprints/baserow', 'Application', true),
        record(`PostgresDBInstance@${STD}`, 'Database', true),
    ])).toEqual([
        'Baserow@unfurl.cloud/onecommons/blueprints/baserow',
        `PostgresDBInstance@${STD}`,
    ])
})

test('a /types export, which records no such thing, keeps the connect test', async () => {
    const exported = (name, implementations) => ({
        __typename: 'ResourceType', name, title: name, extends: [name], implementations,
        implementation_requirements: [], metadata: {category: 'app'}, _sourceinfo: {url: '', file: ''},
        inputsSchema: {}, requirements: [],
    })
    expect(await drawnFrom([exported('Generic', ['create']), exported('Blueprint', ['connect', 'create'])]))
        .toEqual(['Blueprint'])
})
