// Mock-only companion to unfurl-server.test.js (which also runs live): the
// /types fetch and its caches, export params from a repository url, and the
// developer-override path through the cross-origin iframe.

jest.mock('~/lib/utils/axios_utils', () => ({__esModule: true, default: {get: jest.fn(), post: jest.fn()}}))
jest.mock('./crossorigin-xhr', () => ({XhrIFrame: jest.fn()}))

// The module caches /types responses, the cloudmap combination and the health
// check in module scope, so each test loads its own copy.
let server, axios, XhrIFrame
beforeEach(() => {
    jest.isolateModules(() => {
        server = require('./unfurl-server')
        axios = require('~/lib/utils/axios_utils').default
        XhrIFrame = require('./crossorigin-xhr').XhrIFrame
    })
    sessionStorage.clear()
    localStorage.clear()
    Object.assign(window.gon, {unfurl_gui: true, current_username: 'tester'})
    delete window.gon.home_project
    delete window.gon.cloudmap
    delete window.$store
})

const urlsRequested = () => axios.get.mock.calls.map(([url]) => url)

describe('repoToExportParams', () => {
    it('reads the project path and branch from the url', () => {
        expect(server.repoToExportParams({url: 'https://gitlab.example/org/types.git#main'}))
            .toEqual({projectPath: 'org/types', branch: 'main'})
    })

    it('takes the file from the fragment, or from the entry when it has one', () => {
        expect(server.repoToExportParams({url: 'https://gitlab.example/org/types#main:a.yaml'}).file).toBe('a.yaml')
        expect(server.repoToExportParams({url: 'https://gitlab.example/org/types#main:a.yaml', file: 'b.yaml'}).file).toBe('b.yaml')
    })

    // `unfurl serve --gui` on a local project has no url to export through
    it.each(['', '/home/me/project'])('is null for %p', (url) => {
        expect(server.repoToExportParams({url})).toBeNull()
    })

    it('compares imports by what they export', () => {
        expect(server.importsAreEqual(
            {url: 'https://gitlab.example/org/types.git#main'},
            {url: 'https://gitlab.example/org/types#main'},
        )).toBe(true)
        expect(server.importsAreEqual(
            {url: 'https://gitlab.example/org/types#main'},
            {url: 'https://gitlab.example/org/types#dev'},
        )).toBe(false)
    })
})

describe('fetchTypeRepositories', () => {
    const typesFor = {
        'org/base': {
            ResourceType: {Compute: {name: 'Compute'}, Shared: {name: 'Shared', from: 'base'}},
            Overview: {categories: {compute: 'Compute'}},
        },
        'org/app': {
            // an incomplete type must not displace a complete one already seen
            ResourceType: {Shared: {name: 'Shared', _sourceinfo: {incomplete: true}}, App: {name: 'App', directives: ['substitute']}},
            ApplicationBlueprint: {bp: {primary: 'App'}},
            ResourceTemplate: {db: {name: 'db'}},
            DeploymentTemplate: {aws: {cloud: 'unfurl.relationships.ConnectsTo.AWSAccount', ResourceTemplate: {vm: {name: 'vm'}}}},
            Overview: {categories: {apps: 'Apps'}},
        },
    }

    let cloudmapResponse, librariesResponse
    beforeEach(() => {
        cloudmapResponse = {result: {}}
        librariesResponse = {result: {}}
        axios.get.mockImplementation(async url => {
            if(url.includes('/cloudmap?')) {
                const response = url.includes('kind=artifacts') ? librariesResponse : cloudmapResponse
                if(response instanceof Error) throw response
                return {data: response}
            }
            const project = decodeURIComponent(url.match(/auth_project=([^&]+)/)[1])
            return {data: typesFor[project]}
        })
        jest.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => console.warn.mockRestore())

    const typesRequested = () => urlsRequested().filter(url => url.includes('/types?'))
    // the types; the type libraries are a request of their own, once a page
    const cloudmapRequested = () => urlsRequested().filter(url => url.includes('/cloudmap?') && url.includes('kind=types'))
    const librariesRequested = () => urlsRequested().filter(url => url.includes('/cloudmap?') && url.includes('kind=artifacts'))

    const repositories = [
        {url: 'https://gitlab.example/org/base#main'},
        {url: 'https://gitlab.example/org/app#main', temp: true},
        {url: ''},
    ]

    it('merges every repository\'s types and categories', async () => {
        const {types, categories} = await server.fetchTypeRepositories(repositories)

        expect(Object.keys(types).sort()).toEqual(['App', 'Compute', 'Shared'])
        expect(types.Shared.from).toBe('base')
        expect(categories).toEqual({compute: 'Compute', apps: 'Apps'})
    })

    it('groups the templates a substitutable primary may copy', async () => {
        const {nestedTemplatesByPrimary} = await server.fetchTypeRepositories(repositories)

        expect(nestedTemplatesByPrimary).toEqual({App: {
            shared: {db: {name: 'db'}},
            local: {'unfurl.relationships.ConnectsTo.AWSAccount': {vm: {name: 'vm'}}},
        }})
    })

    // a published blueprint's root type, its source artifact and repository
    const BLUEPRINT = 'Blog@gitlab.example/org/blog'
    const SOURCE = 'git://gitlab.example/org/blog.git#:ensemble-template.yaml'
    const blueprintTypes = {
        result: {types: {[BLUEPRINT]: {extends: [BLUEPRINT], source: SOURCE, metadata: {title: 'Blog'}}}},
        followed: {artifacts: {[SOURCE]: {}}, repositories: {'git://gitlab.example/org/blog.git': {protocols: ['https']}}},
    }
    const cloudmapParams = () => new URLSearchParams(cloudmapRequested()[0].split('?')[1])

    it("merges in the published blueprints' root types, from one /cloudmap request a page", async () => {
        window.$store = {getters: {getHomeProjectPath: 'tester/dashboard'}}
        cloudmapResponse = blueprintTypes
        const {types} = await server.fetchTypeRepositories(repositories)
        await server.fetchTypeRepositories(repositories.slice(0, 1), {implementation_requirements: 'x'})

        expect(typesRequested().filter(url => url.includes('cloudmap'))).toEqual([])
        expect(cloudmapRequested()).toEqual([expect.stringContaining('auth_project=tester%2Fdashboard')])
        const params = cloudmapParams()
        expect(params.get('kind')).toBe('types')
        // blueprints' roots, and the types libraries record implementations for
        expect(params.getAll('any')).toEqual(['/source,/unfurl.tosca.metadata/implementations'])
        expect(params.get('rels')).toBe('source,source/repository')
        // no environment: every blueprint, as before
        expect(types[BLUEPRINT]).toMatchObject({
            title: 'Blog', directives: ['substitute'],
            _sourceinfo: {url: 'https://gitlab.example/org/blog.git', file: 'ensemble-template.yaml', incomplete: true},
        })
        expect(types.Shared.from).toBe('base')
    })

    it("keeps only the blueprints an environment's connections can implement, a request for each", async () => {
        const AWS = 'unfurl.relationships.ConnectsTo.AWSAccount'
        cloudmapResponse = blueprintTypes
        await server.fetchTypeRepositories(repositories.slice(0, 1), {connections: [AWS]})
        await server.fetchTypeRepositories(repositories.slice(0, 1), {connections: [AWS]})
        await server.fetchTypeRepositories(repositories.slice(0, 1))

        expect(cloudmapRequested()).toHaveLength(2)
        expect(librariesRequested()).toHaveLength(1)
        expect(cloudmapParams().getAll('any')[1]).toBe(
            `!/dependencies/implementation_requirements,/dependencies/implementation_requirements:>${JSON.stringify([AWS])}`)
        // the connections go to the cloudmap, not to /types
        expect(typesRequested().some(url => url.includes('connections'))).toBe(false)
    })

    it('warns when /cloudmap stopped following at its cap', async () => {
        cloudmapResponse = {...blueprintTypes, followed_truncated: true}
        await server.fetchTypeRepositories(repositories.slice(0, 1))
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('stopped following at its cap'), expect.anything())
    })

    // a type library's types: no source, found through the library in their package's repository
    const LIBRARY = 'git://gitlab.example/org/lib.git#:dummy-ensemble.yaml'
    const CACHE = 'Cache@gitlab.example/org/lib:cache'
    // base's package, which base's export imports: at the version it imports
    const IMPORTED = 'Shared@gitlab.example/org/base:shared'
    const NEWER = 'Compute@gitlab.example/org/base:compute'
    const libraryTypes = {
        result: {types: {
            ...blueprintTypes.result.types,
            [CACHE]: {extends: [CACHE], 'unfurl.tosca.metadata': {implementations: ['create']}},
            [IMPORTED]: {extends: [IMPORTED], 'unfurl.tosca.metadata': {implementations: ['create']}},
            [NEWER]: {extends: [NEWER], 'unfurl.tosca.metadata': {implementations: ['create']}},
        }},
        followed: blueprintTypes.followed,
    }
    const libraries = {
        result: {artifacts: {[LIBRARY]: {}, 'git://gitlab.example/org/base.git#:dummy-ensemble.yaml': {}}},
        followed: {repositories: {
            'git://gitlab.example/org/lib.git': {protocols: ['https']},
            'git://gitlab.example/org/base.git': {protocols: ['https']},
        }},
    }

    it("offers the types of libraries the repositories don't import, to be fetched from the library", async () => {
        cloudmapResponse = libraryTypes
        librariesResponse = libraries
        const exported = {...typesFor['org/base'], ResourceType: {...typesFor['org/base'].ResourceType, [IMPORTED]: {name: IMPORTED}}}
        const get = axios.get.getMockImplementation()
        axios.get.mockImplementation(async url => url.includes('/types?') ? {data: exported} : get(url))
        const {types} = await server.fetchTypeRepositories(repositories.slice(0, 1))

        expect(types[CACHE]).toMatchObject({
            directives: [],
            _sourceinfo: {url: 'https://gitlab.example/org/lib.git', file: 'dummy-ensemble.yaml', incomplete: true},
        })
        // the imported package's own export stands: its type stays complete, and
        // one its version doesn't define (the cloudmap may record a newer one) isn't offered
        expect(types[IMPORTED]).toEqual({name: IMPORTED})
        expect(types[NEWER]).toBeUndefined()
        expect(types[BLUEPRINT].directives).toEqual(['substitute'])
        expect(librariesRequested()[0]).toContain('type=cloudmap.artifacts.tosca.TypeLibrary')
    })

    // as staging's cloudmap records them since 2026-12-06: a library's types name the library as their source
    describe('when a library type records its library as its source', () => {
        const STD_LIBRARY = 'git://gitlab.example/org/std.git#:dummy-ensemble.yaml'
        const OLD_LIBRARY = 'git://gitlab.example/org/old-types.git#:dummy-ensemble.yaml'
        const ZONE = 'Route53DNSZone@gitlab.example/org/std:dns_services'
        const OLD_ZONE = 'Route53DNSZone@gitlab.example/org/old-types'
        const sourcedLibraryTypes = {
            result: {types: {
                [ZONE]: {extends: [ZONE], source: STD_LIBRARY, metadata: {title: 'Amazon Web Services DNS'},
                    'unfurl.tosca.metadata': {implementations: ['create']}},
                [OLD_ZONE]: {extends: [OLD_ZONE], source: OLD_LIBRARY, 'unfurl.tosca.metadata': {implementations: ['create']}},
            }},
            followed: {repositories: {}},
        }
        const sourcedLibraries = {result: {artifacts: {[STD_LIBRARY]: {}, [OLD_LIBRARY]: {}}}, followed: {repositories: {}}}
        // std's export, which the repository imports: its type has the category the dialog's tab comes from
        const exported = {...typesFor['org/base'], ResourceType: {
            ...typesFor['org/base'].ResourceType,
            [ZONE]: {name: ZONE, metadata: {category: 'dns', deprecates: OLD_ZONE}},
        }}

        beforeEach(() => {
            cloudmapResponse = sourcedLibraryTypes
            librariesResponse = sourcedLibraries
            const get = axios.get.getMockImplementation()
            axios.get.mockImplementation(async url => url.includes('/types?') ? {data: exported} : get(url))
        })

        it("keeps the imported library's own type, category and all, rather than a blueprint placeholder", async () => {
            const {types} = await server.fetchTypeRepositories(repositories.slice(0, 1))
            expect(types[ZONE]).toEqual({name: ZONE, metadata: {category: 'dns', deprecates: OLD_ZONE}})
        })

        it('offers no type an exported type deprecates', async () => {
            const {types} = await server.fetchTypeRepositories(repositories.slice(0, 1))
            expect(types[OLD_ZONE]).toBeUndefined()
        })
    })

    it("keeps the blueprints when the libraries can't be read, and asks again next time", async () => {
        cloudmapResponse = libraryTypes
        librariesResponse = new Error('unavailable')
        const {types} = await server.fetchTypeRepositories(repositories.slice(0, 1))
        expect(Object.keys(types)).toContain(BLUEPRINT)
        expect(types[CACHE]).toBeUndefined()

        await server.fetchTypeRepositories(repositories.slice(0, 1), {connections: ['x']})
        expect(librariesRequested()).toHaveLength(2)
    })

    // on Unfurl Cloud with no cloudmap project the path was '', and asking
    // GitLab whether '' is public fetched /api/v4/projects/ -- every project
    it('looks up no project for a cloudmap without one', async () => {
        window.gon.unfurl_gui = false
        const get = axios.get.getMockImplementation()
        axios.get.mockImplementation(async (url, ...rest) =>
            url.startsWith('/api/v4/') ? {data: url.includes('unfurl_access_token') ? {token: 't'} : {visibility: 'private'}} : get(url, ...rest))
        await server.fetchTypeRepositories(repositories.slice(0, 1))
        expect(cloudmapRequested()).toHaveLength(1)
        expect(urlsRequested()).not.toContain('/api/v4/projects/')
    })

    describe('on Unfurl Cloud, deciding whether /types carries credentials', () => {
        const projectLookups = () => urlsRequested().filter(url => url == '/api/v4/projects/org%2Fbase')
        const typesHeaders = () => axios.get.mock.calls.filter(([url]) => url.includes('/types?')).map(([, config]) => config?.headers || {})
        let visibility, typesFail
        beforeEach(() => {
            window.gon.unfurl_gui = false
            window.gon.cloudmap = false
            visibility = 'public'
            typesFail = false
            const get = axios.get.getMockImplementation()
            axios.get.mockImplementation(async (url, config) => {
                if(url.includes('unfurl_access_token')) return {data: {token: 't'}}
                if(url.startsWith('/api/v4/projects/')) return {data: {visibility}}
                if(url.includes('/types?') && typesFail && !config?.headers?.['x-git-credentials']) throw new Error('404')
                return get(url, config)
            })
        })
        // a new page: fresh modules, the same localStorage and the same server
        const reload = () => {
            const impl = axios.get.getMockImplementation()
            jest.isolateModules(() => {
                server = require('./unfurl-server')
                axios = require('~/lib/utils/axios_utils').default
            })
            axios.get.mockImplementation(impl)
        }

        it('sends none for a public project, and remembers that across page loads', async () => {
            await server.fetchTypeRepositories(repositories.slice(0, 1))
            expect(projectLookups()).toHaveLength(1)
            expect(typesHeaders()[0]).not.toHaveProperty('x-git-credentials')

            reload()
            await server.fetchTypeRepositories(repositories.slice(0, 1))
            expect(projectLookups()).toHaveLength(0)
            expect(typesHeaders()[0]).not.toHaveProperty('x-git-credentials')
        })

        it('retries with credentials when a remembered "public" has gone private', async () => {
            await server.fetchTypeRepositories(repositories.slice(0, 1))
            reload()
            typesFail = true
            visibility = 'private'
            const {types} = await server.fetchTypeRepositories(repositories.slice(0, 1))
            expect(Object.keys(types)).toContain('Compute')
            expect(typesHeaders().at(-1)).toHaveProperty('x-git-credentials')
            expect(JSON.parse(localStorage['unfurl-gui:project-visibility'])).not.toHaveProperty('org/base')
        })
    })

    it('asks nothing of a server without a cloudmap', async () => {
        window.gon.cloudmap = false
        const {types} = await server.fetchTypeRepositories(repositories.slice(0, 1))
        expect(cloudmapRequested()).toEqual([])
        expect(Object.keys(types).sort()).toEqual(['Compute', 'Shared'])
    })

    it('reads the cloudmap on the branch its setting names', async () => {
        localStorage['unfurl_gui:cloudmapRepo'] = 'org/cloudmap#testing'
        await server.fetchTypeRepositories(repositories.slice(0, 1))
        expect(cloudmapRequested()[0]).toContain('/cloudmap?branch=testing&auth_project=org%2Fcloudmap&')
    })

    it('leaves the cloudmap out when the caller opts out', async () => {
        await server.fetchTypeRepositories(repositories.slice(0, 1), {cloudmap: false})
        expect(cloudmapRequested()).toEqual([])
    })

    it('keeps the types when /cloudmap fails, and asks again next time', async () => {
        cloudmapResponse = new Error('unavailable')
        const {types} = await server.fetchTypeRepositories(repositories.slice(0, 1))
        await server.fetchTypeRepositories(repositories.slice(0, 1))

        expect(Object.keys(types).sort()).toEqual(['Compute', 'Shared'])
        expect(cloudmapRequested()).toHaveLength(2)
    })

    it('shares one request between concurrent fetches of the same repository', async () => {
        await Promise.all([
            server.fetchTypeRepositories(repositories.slice(0, 1)),
            server.fetchTypeRepositories(repositories.slice(0, 1)),
        ])
        expect(typesRequested()).toHaveLength(1)
        expect(cloudmapRequested()).toHaveLength(1)
    })

    it('keys the cache by the file it sends', async () => {
        const url = 'https://gitlab.example/org/base#main'
        await server.fetchTypeRepositories([{url, file: 'a.yaml'}])
        await server.fetchTypeRepositories([{url, file: 'b.yaml'}])
        // the server never sees what follows '#'
        await server.fetchTypeRepositories([{url, file: 'b.yaml#spec/service_template'}])

        expect(typesRequested()).toHaveLength(2)
        expect(typesRequested()[1]).toContain('file=b.yaml')
    })

    it('fetches only temporary repositories with tempOnly', async () => {
        await server.fetchTypeRepositories(repositories, {tempOnly: true})
        expect(typesRequested()).toEqual([expect.stringContaining('auth_project=org%2Fapp')])
    })

    it('reuses a response for the same project, branch and params', async () => {
        await server.fetchTypeRepositories(repositories)
        await server.fetchTypeRepositories(repositories)
        expect(typesRequested()).toHaveLength(2)
    })

    it('passes implementation_requirements through and keys the cache by it', async () => {
        await server.fetchTypeRepositories(repositories.slice(0, 1), {implementation_requirements: ['a', 'b']})
        await server.fetchTypeRepositories(repositories.slice(0, 1), {implementation_requirements: 'c'})

        expect(typesRequested()[0]).toContain('implementation_requirements=a&implementation_requirements=b')
        expect(typesRequested()[1]).toContain('implementation_requirements=c')
    })
})

describe('fetchCloudmapServices', () => {
    const TYPE = 'SoftwareService@unfurl.cloud/onecommons/std:generic_types'
    let failing
    beforeEach(() => {
        failing = false
        axios.get.mockImplementation(async () => {
            if(failing) throw new Error('unavailable')
            return {data: {result: {services: {}}}}
        })
        jest.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => console.warn.mockRestore())

    // a standalone server with no upstream: gon.cloudmap's nulls name no project
    it('asks for the services of a type and what made them, once a page per type', async () => {
        window.gon.cloudmap = {auth_project: null, branch: null, file_path: null}
        await Promise.all([server.fetchCloudmapServices(TYPE), server.fetchCloudmapServices(TYPE)])
        await server.fetchCloudmapServices('Other@example.com/org/types')

        expect(urlsRequested()).toHaveLength(2)
        expect(urlsRequested()[0]).toContain(
            `/cloudmap?kind=services&type=${encodeURIComponent(TYPE)}&follow=1000&rels=instantiated_by&select=`)
    })

    it('answers empty, and asks nothing, when the server has no cloudmap', async () => {
        window.gon.cloudmap = false
        expect(await server.fetchCloudmapServices(TYPE)).toEqual({})
        expect(await server.fetchCloudmapServices(TYPE)).toEqual({})
        expect(urlsRequested()).toEqual([])
    })

    it("reads the dashboard's own cloudmap file when the standalone server names it", async () => {
        window.gon.cloudmap = {auth_project: 'me/dashboard', branch: null, file_path: 'cloudmap.yaml'}
        await server.fetchCloudmapServices(TYPE)
        expect(urlsRequested()[0]).toMatch(/\/cloudmap\?auth_project=me%2Fdashboard&kind=services&.*&cloudmap_path=cloudmap\.yaml$/)
    })

    it("sends /cloudmap's other endpoints to the same cloudmap", async () => {
        window.gon.cloudmap = {auth_project: 'me/dashboard', branch: null, file_path: 'cloudmap.yaml'}
        await server.getFromCloudmap('/cloudmap/graph', ['url=git%3A%2F%2Fx'])
        expect(urlsRequested()[0]).toMatch(/\/cloudmap\/graph\?auth_project=me%2Fdashboard&url=git%3A%2F%2Fx&cloudmap_path=cloudmap\.yaml$/)
    })

    describe('credentials', () => {
        const cloudmapHeaders = () => axios.get.mock.calls
            .filter(([url]) => url.includes('/cloudmap?'))
            .map(([, config]) => config?.headers || {})
        const tokenFetches = () => urlsRequested().filter(url => url.includes('unfurl_access_token'))
        beforeEach(() => {
            // Unfurl Cloud: the token and visibility come from gitlab
            window.gon.unfurl_gui = false
            axios.get.mockImplementation(async url => {
                if(url.includes('unfurl_access_token')) return {data: {token: 't'}}
                if(url.startsWith('/api/v4/projects/')) return {data: {visibility: 'private'}}
                return {data: {result: {services: {}}}}
            })
        })

        // /cloud: nothing names a project, so the server reads its public cloudmaps
        it('sends none, and fetches no token, when no project is named', async () => {
            window.gon.cloudmap = {auth_project: null, branch: null, file_path: null}
            await server.getCloudmap(['kind=types'])

            expect(urlsRequested().find(url => url.includes('/cloudmap?'))).not.toContain('auth_project')
            expect(cloudmapHeaders()[0]).not.toHaveProperty('x-git-credentials')
            expect(tokenFetches()).toEqual([])
        })

        it("reads the public view on request, whatever the page's cloudmap", async () => {
            window.gon.cloudmap = {auth_project: 'me/dashboard', branch: 'main', file_path: 'cloudmap.yaml'}
            await server.getCloudmap(['kind=services'], {publicView: true})

            const url = urlsRequested().find(url => url.includes('/cloudmap?'))
            expect(url).not.toMatch(/auth_project|branch=|cloudmap_path/)
            expect(cloudmapHeaders()[0]).not.toHaveProperty('x-git-credentials')
            expect(tokenFetches()).toEqual([])
        })

        it("sends them for a private project's cloudmap", async () => {
            window.gon.cloudmap = {auth_project: 'me/dashboard', branch: null, file_path: null}
            await server.getCloudmap(['kind=types'])

            expect(cloudmapHeaders()[0]).toHaveProperty('x-git-credentials')
        })
    })

    it('answers nothing when /cloudmap fails, and asks again next time', async () => {
        failing = true
        expect(await server.fetchCloudmapServices(TYPE)).toBeUndefined()
        failing = false
        expect(await server.fetchCloudmapServices(TYPE)).toEqual({result: {services: {}}})
        expect(urlsRequested()).toHaveLength(2)
    })
})

describe('credentials for /types', () => {
    beforeEach(() => {
        window.gon.unfurl_gui = false
        axios.get.mockImplementation(async url => {
            if(url == '/api/v4/unfurl_access_token') return {data: {token: 'tok'}}
            if(url.startsWith('/api/v4/projects/')) return {data: {visibility}}
            return {data: {ResourceType: {}}}
        })
    })
    let visibility
    const typesCall = () => axios.get.mock.calls.find(([url]) => url.includes('/types?'))

    it('sends credentials for a private project', async () => {
        visibility = 'private'
        await server.unfurlServerGetTypes({projectPath: 'org/private', branch: 'main'})
        expect(typesCall()[1].headers['x-git-credentials']).toBe(btoa('tester:tok'))
    })

    it('leaves them off for a public one', async () => {
        visibility = 'public'
        await server.unfurlServerGetTypes({projectPath: 'org/public', branch: 'main'})
        expect(typesCall()[1].headers['x-git-credentials']).toBeUndefined()
    })
})

describe('with a developer server override', () => {
    let iframeXhr
    beforeEach(() => {
        localStorage['unfurl-server-url'] = 'http://dev.example:5001'
        iframeXhr = jest.fn(async (method, url) => ({status: 200, data: url.includes('/health') ? {} : {ResourceType: {}}}))
        XhrIFrame.mockImplementation(() => ({ready: Promise.resolve(), doXhr: iframeXhr}))
    })

    it('goes through one cross-origin iframe, after a health check', async () => {
        await server.unfurlServerGetTypes({projectPath: 'org/a', branch: 'main'})
        await server.unfurlServerGetTypes({projectPath: 'org/b', branch: 'main'})

        expect(axios.get).not.toHaveBeenCalled()
        expect(XhrIFrame).toHaveBeenCalledTimes(1)
        expect(XhrIFrame).toHaveBeenCalledWith({rejectErrorCode: true})
        expect(iframeXhr.mock.calls.map(([method, url]) => `${method} ${url.split('?')[0]}`)).toEqual([
            'GET http://dev.example:5001/health',
            'GET http://dev.example:5001/types',
            'GET http://dev.example:5001/types',
        ])
        const [, url, body, headers] = iframeXhr.mock.calls[1]
        expect(url).toContain('auth_project=org%2Fa')
        expect(body).toBeNull()
        expect(headers).toEqual({})
    })

    it('remembers a passed health check across page loads', async () => {
        await server.healthCheckIfNeeded('org/a')
        expect(Object.keys(localStorage)).toContain('unfurl_gui:ufsv_dev:http://dev.example:5001:tester:org/a')

        jest.isolateModules(() => { server = require('./unfurl-server') })
        iframeXhr.mockClear()
        expect(server.healthCheckIfNeeded('org/a')).toBeUndefined()
        expect(iframeXhr).not.toHaveBeenCalled()
    })

    it('reports an unreachable server', async () => {
        iframeXhr.mockRejectedValue(new Error('Network Error'))
        await expect(server.unfurlServerGetTypes({projectPath: 'org/a', branch: 'main'}))
            .rejects.toThrow('Unable to reach Unfurl Server')
    })
})
