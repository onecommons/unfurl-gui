// The placeholders a requirement can be filled with from the cloudmap
// (cloudmap-types.ts cloudmapTypes), from a
// /cloudmap?kind=types&any=/source,/unfurl.tosca.metadata/implementations&follow&rels=source,source/repository
// answer and the type libraries'
import {cloudmapTypes, resourceTypeExtends} from './cloudmap-types'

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
        // no title or implementations, and its repository wasn't followed;
        // recorded as the analyzer now records extends: ancestors only
        [GHOST]: {extends: [WEBAPP], source: GHOST_SOURCE},
        // a library's type, recorded only as a blueprint's dependency: no implementations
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
        implementation_requirements: [],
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

const STD_LIBRARY = 'git://unfurl.cloud/onecommons/std.git#:dummy-ensemble.yaml'
const RDS = 'AWSRDSPostgres@unfurl.cloud/onecommons/std:aws/db'
const AWS = 'unfurl.relationships.ConnectsTo.AWSAccount'
const libraries = {
    result: {artifacts: {
        [STD_LIBRARY]: {},
        'git://unfurl.cloud/onecommons/std.git#:other-library.yaml': {},
    }},
    followed: {repositories: {'git://unfurl.cloud/onecommons/std.git': {protocols: ['https', 'ssh']}}},
}
const libraryResponse = {result: {types: {
    [RDS]: {
        extends: [RDS, 'PostgresDB@unfurl.cloud/onecommons/std:generic_types'],
        metadata: {title: 'Amazon RDS for PostgreSQL', thumbnail_url: 'https://example.com/rds.png'},
        dependencies: {implementation_requirements: {[AWS]: null}},
        'unfurl.tosca.metadata': {implementations: ['create'], operations: ['create']},
    },
    // a library's type, recorded only as a blueprint's dependency
    [WEBAPP]: {extends: [WEBAPP]},
    // named for a host no library is recorded at (a mirror)
    'Elsewhere@gitlab.com/onecommons/std:generic_types': {extends: [], 'unfurl.tosca.metadata': {implementations: ['create']}},
}}}

it("makes a placeholder for each type a library defines, to be fetched from the library", () => {
    const types = cloudmapTypes(libraryResponse, libraries)

    expect(Object.keys(types)).toEqual([RDS])
    expect(types[RDS]).toEqual({
        __typename: 'ResourceType',
        name: RDS,
        requirements: [],
        extends: [RDS, 'PostgresDB@unfurl.cloud/onecommons/std:generic_types'],
        title: 'Amazon RDS for PostgreSQL',
        // the repository's first library, in key order
        _sourceinfo: {file: 'dummy-ensemble.yaml', url: 'https://unfurl.cloud/onecommons/std.git', incomplete: true},
        inputsSchema: {},
        implementations: ['create'],
        implementation_requirements: [AWS],
        // used as it is, not deployed as a nested blueprint
        directives: [],
        icon: 'https://example.com/rds.png',
        metadata: {},
    })
})

it("leaves a library's types out without the libraries", () => {
    expect(cloudmapTypes(libraryResponse)).toEqual({})
})

it("puts the type itself first in extends, whichever way its record was written", () => {
    // ancestors only, as the analyzer records them, and with the type itself
    // first, as records written before that still are
    expect(resourceTypeExtends(GHOST, [WEBAPP])).toEqual([GHOST, WEBAPP])
    expect(resourceTypeExtends(GHOST, [GHOST, WEBAPP])).toEqual([GHOST, WEBAPP])
    expect(resourceTypeExtends(WEBAPP, [])).toEqual([WEBAPP])
    expect(resourceTypeExtends(WEBAPP, undefined)).toEqual([WEBAPP])

    const types = cloudmapTypes(response)
    expect(types[GHOST].extends).toEqual([GHOST, WEBAPP])
    expect(types[BASEROW].extends).toEqual([BASEROW, WEBAPP, 'tosca.nodes.Root'])
})
