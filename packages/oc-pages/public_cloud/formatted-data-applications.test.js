// Which Application types /cloud draws: those a user deploys, not the generic
// ones blueprints are built from (formatted-data.js isGenericApplication)
import getFormattedData from './formatted-data'
import getData from './raw-data'
import {cloudmapTypeToResourceType} from './cloudmap-catalog'

jest.mock('./raw-data', () => ({__esModule: true, default: jest.fn()}))
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({}))

const STD = 'unfurl.cloud/onecommons/std:generic_types'

// a type record as the analyzer writes it
function record(name, topic, {implementations = ['create'], operations = [], source} = {}) {
    return cloudmapTypeToResourceType(name, {
        name,
        kind: 'component',
        extends: [name],
        metadata: {topics: [topic]},
        'unfurl.tosca.metadata': {implementations, operations},
        ...(source ? {source} : {}),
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

test('draws a blueprint and an application with operations of its own, not a generic base', async () => {
    const drawn = await drawnFrom([
        // creatable only through its requirements: what a blueprint extends
        record(`ContainerApp@${STD}`, 'Application'),
        // built the same way, but a blueprint's root type: what a user deploys
        record('Baserow@unfurl.cloud/onecommons/blueprints/baserow', 'Application', {
            source: 'git://unfurl.cloud/onecommons/blueprints/baserow.git#:ensemble-template.yaml%23spec/service_template',
        }),
        record(`UnfurlServerApp@${STD}`, 'Application', {implementations: ['configure'], operations: ['configure']}),
    ])
    expect(drawn).toEqual([
        'Baserow@unfurl.cloud/onecommons/blueprints/baserow',
        `UnfurlServerApp@${STD}`,
    ])
})

test('only an application has to define operations of its own', async () => {
    // self-hosted: creatable through its requirements, like the generic apps
    expect(await drawnFrom([record(`PostgresDBInstance@${STD}`, 'Database')]))
        .toEqual([`PostgresDBInstance@${STD}`])
})

test('a /types export, which records no operations, keeps the connect test', async () => {
    const exported = (name, implementations) => ({
        __typename: 'ResourceType', name, title: name, extends: [name], implementations,
        implementation_requirements: [], metadata: {category: 'app'}, _sourceinfo: {url: '', file: ''},
        inputsSchema: {}, requirements: [],
    })
    expect(await drawnFrom([exported('Generic', ['create']), exported('Blueprint', ['connect', 'create'])]))
        .toEqual(['Blueprint'])
})
