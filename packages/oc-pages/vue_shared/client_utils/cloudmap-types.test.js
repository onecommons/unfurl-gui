// The placeholders a requirement can be filled with from the cloudmap
// (cloudmap-types.ts cloudmapTypes), from a
// /cloudmap?kind=types&exists=/source&follow&rels=source,source/repository answer
import {cloudmapTypes} from './cloudmap-types'

const BASEROW = 'Baserow@gitlab.com/onecommons/blueprints/baserow'
const BASEROW_SOURCE = 'git://unfurl.cloud/onecommons/blueprints/baserow.git#:ensemble-template.yaml%23spec/service_template'
const GHOST = 'GhostCMS@unfurl.cloud/onecommons/blueprints/ghost'
const GHOST_SOURCE = 'git://unfurl.cloud/onecommons/blueprints/ghost.git#:ensemble-template.yaml%23spec/service_template'
const WEBAPP = 'unfurl.nodes.WebApp@unfurl.cloud/onecommons/std:generic_types'

// shaped as 5018's scratch cloudmap answers it
const response = {
    result: {types: {
        [BASEROW]: {
            extends: [BASEROW, WEBAPP, 'tosca.nodes.Root'],
            source: BASEROW_SOURCE,
            metadata: {title: 'Baserow', description: 'A no-code database'},
            'unfurl.tosca.metadata': {implementations: ['create']},
        },
        // no title or implementations, and its repository wasn't followed
        [GHOST]: {extends: [GHOST, WEBAPP], source: GHOST_SOURCE},
        // a library type: no source, so not a blueprint's root
        [WEBAPP]: {extends: [WEBAPP]},
    }},
    followed: {
        artifacts: {
            [BASEROW_SOURCE]: {
                metadata: {thumbnail_url: 'https://example.com/baserow.png'},
                dependencies: {db: {'PostgresDB@unfurl.cloud/onecommons/std:generic_types': null}},
            },
            [GHOST_SOURCE]: {metadata: {description: 'A blog'}},
        },
        repositories: {'git://unfurl.cloud/onecommons/blueprints/baserow.git': {protocols: ['https', 'ssh']}},
    },
}

it("makes a placeholder for each blueprint's root type, to be fetched from its repository", () => {
    const types = cloudmapTypes(response)

    expect(Object.keys(types)).toEqual([BASEROW, GHOST])
    expect(types[BASEROW]).toEqual({
        __typename: 'ResourceType',
        name: BASEROW,
        requirements: [],
        extends: [BASEROW, WEBAPP, 'tosca.nodes.Root'],
        title: 'Baserow',
        _sourceinfo: {
            file: 'ensemble-template.yaml#spec/service_template',
            url: 'https://unfurl.cloud/onecommons/blueprints/baserow.git',
            incomplete: true,
        },
        inputsSchema: {},
        implementations: ['create'],
        directives: ['substitute'],
        description: 'A no-code database',
        icon: 'https://example.com/baserow.png',
        metadata: {components: ['PostgresDB@unfurl.cloud/onecommons/std:generic_types']},
    })
})

it("falls back to the artifact's description, the type's name and both implementations", () => {
    const ghost = cloudmapTypes(response)[GHOST]

    expect(ghost.title).toBe('GhostCMS')
    expect(ghost.description).toBe('A blog')
    expect(ghost.implementations).toEqual(['connect', 'create'])
    // its repository wasn't followed: the artifact's own url, over https,
    // whose fragment repoToExportParams reads as the branch and file
    expect(ghost._sourceinfo.url).toBe(GHOST_SOURCE.replace('git://', 'https://'))
})

it('makes none from an empty or missing response', () => {
    expect(cloudmapTypes(undefined)).toEqual({})
    expect(cloudmapTypes({result: {}})).toEqual({})
})
