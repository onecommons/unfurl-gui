// template_resources in a store with the real modules it works through
// (blueprint, environments, deployments, updates, errors); only the network is mocked.
import Vuex from 'vuex'
import {unfurlServerExport, fetchTypeRepositories, fetchCloudmapServices} from 'oc_vue_shared/client_utils/unfurl-server'
import cloudmapServices from 'oc_vue_shared/client_utils/cloudmap-services.fixture.json'
import {fetchLastCommit} from 'oc_vue_shared/client_utils/projects'
import templateResources from './template_resources'
import blueprint from './project_application_blueprint'
import environments from './environments'
import deployments from './deployments'
import updates from './deployment_template_updates'
import errors from 'oc_vue_shared/store_modules/errors'

jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    ...jest.requireActual('oc_vue_shared/client_utils/unfurl-server'),
    unfurlServerExport: jest.fn(), fetchTypeRepositories: jest.fn(), unfurlServerUpdate: jest.fn(), awaitQueuedWrite: jest.fn(),
    fetchCloudmapServices: jest.fn(),
}))
jest.mock('oc_vue_shared/client_utils/projects', () => ({
    ...jest.requireActual('oc_vue_shared/client_utils/projects'),
    fetchLastCommit: jest.fn(), fetchProjectInfo: jest.fn(), getOrFetchCurrentBranch: jest.fn(),
}))

const DB_TYPE = {name: 'DB', title: 'Database', extends: ['DB', 'Store'], implementations: ['create'], implementation_requirements: [], inputsSchema: {properties: {size: {default: 'small'}}}, requirements: [], metadata: {}, _sourceinfo: {file: 'db.yaml'}}

// a blueprint: the app needs a database (matched to the_db) and optionally a cache
const exportRoot = () => ({
    ApplicationBlueprint: {wp: {name: 'wp', primary: 'App', deploymentTemplates: ['aws']}},
    ResourceType: {
        App: {name: 'App', extends: ['App'], implementations: ['create'], implementation_requirements: [], inputsSchema: {properties: {title: {}}}, requirements: [{name: 'db', resourceType: 'Store', min: 1, max: 1}, {name: 'cache', resourceType: 'Cache', min: 0, max: 1}]},
        DB: DB_TYPE,
        Redis: {name: 'Redis', extends: ['Cache'], implementations: ['create'], implementation_requirements: [], inputsSchema: {properties: {}}, requirements: [], metadata: {}},
        OldCache: {name: 'OldCache', extends: ['Cache'], implementations: ['create'], implementation_requirements: [], inputsSchema: {properties: {}}, requirements: [], metadata: {}},
        NewCache: {name: 'NewCache', extends: ['Cache'], implementations: ['create'], implementation_requirements: [], inputsSchema: {properties: {}}, requirements: [], metadata: {deprecates: ['OldCache']}},
    },
    ResourceTemplate: {
        the_app: {name: 'the_app', type: 'App', directives: [], properties: [{name: 'title', value: 'Blog'}], dependencies: [
            {name: 'db', match: 'the_db', constraint: {name: 'db', resourceType: 'Store', min: 1, max: 1, visibility: 'visible'}},
            {name: 'cache', match: null, constraint: {name: 'cache', resourceType: 'Cache', min: 0, max: 1, visibility: 'visible'}},
        ]},
        the_db: {name: 'the_db', type: 'DB', directives: [], properties: [{name: 'size', value: 'small'}], dependencies: []},
    },
    DeploymentTemplate: {aws: {name: 'aws', title: 'AWS', primary: 'the_app', cloud: 'unfurl.relationships.ConnectsTo.AWSAccount', blueprint: 'wp', resourceTemplates: []}},
    repositories: {},
})

const prepared = store => {
    // apply the prepared mutations over the exported blueprint, as committing does, without sending
    store.commit('setBaseState', exportRoot())
    store.commit('applyMutations', {dryRun: true})
    return store.state.updates.patches
}

async function loadedStore({environment, root = exportRoot()} = {}) {
    unfurlServerExport.mockResolvedValue(root)
    fetchLastCommit.mockResolvedValue(['abc', 'main', 0, true])
    fetchTypeRepositories.mockResolvedValue({types: {}, nestedTemplatesByPrimary: {}})
    const store = new Vuex.Store({
        modules: {templates: templateResources, blueprint, environments, deployments, updates, errors},
        getters: {
            REVEAL_HIDDEN_TEMPLATES: () => false,
            getHomeProjectPath: () => 'org/dash',
            getCurrentNamespace: () => 'org',
            getUsername: () => 'me',
        },
    })
    await store.dispatch('fetchProject', {projectPath: 'org/wp'})
    if(environment) {
        store.commit('setProjectEnvironments', [environment])
        store.commit('setResourceTypeDictionary', {environment, dict: {}})
    }
    await store.dispatch('populateTemplateResources', {
        projectPath: 'org/wp', templateSlug: 'aws', environmentName: environment?.name,
    })
    return store
}

beforeEach(() => {
    window.gon = {}
    jest.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => console.warn.mockRestore())

describe('populating a deployment template', () => {
    it('puts the primary and its matched templates on cards', async () => {
        const store = await loadedStore()
        const g = store.getters

        expect(g.getPrimaryCard.name).toBe('the_app')
        expect(g.getCardsStacked.map(c => c.name)).toEqual(['the_db'])
        expect(g.getDeploymentTemplate).toMatchObject({name: 'aws', projectPath: 'org/wp'})
        expect(g.getCurrentContext).toBe('blueprint')
        expect(g.lastFetchedFrom).toMatchObject({projectPath: 'org/wp', templateSlug: 'aws', sourceDeploymentTemplate: 'aws'})
        expect(g.primaryCardProperties).toEqual([{name: 'title', value: 'Blog'}])
        expect(g.getCardProperties('the_db')).toEqual([{name: 'size', value: 'small'}])
        expect(g.getCardType('the_db')).toBe('DB')
        expect(g.getCardExtends('the_db')).toEqual(['DB', 'Store'])
        expect(g.getDependencies('the_app').map(d => d.name)).toEqual(['db', 'cache'])
        expect(g.getDependenciesMatchingCard('the_db')).toHaveLength(1)
    })

    it('shows a deployment whose blueprint names no main resource', async () => {
        const store = await loadedStore()
        const populate = async primary => {
            const root = {
                ...exportRoot(),
                Deployment: {live: {name: 'live', title: 'Live', __typename: 'Deployment', primary, deploymentTemplate: 'aws', workflow: 'deploy', status: 1}},
                Resource: {
                    db: {name: 'db', title: 'db', __typename: 'Resource', template: 'the_db', status: 1, attributes: [], dependencies: []},
                    secret: {name: 'secret', title: 'secret', __typename: 'Resource', template: 'the_db', visibility: 'hidden', attributes: [], dependencies: []},
                },
            }
            await store.dispatch('useProjectState', {projectPath: 'org/wp', root})
            return store.dispatch('populateDeploymentResources', {deployment: root.Deployment.live, environmentName: 'prod'})
        }
        await populate('__primary')
        expect(store.getters.getCardsInTopology(store.getters.getPrimaryCard.name).map(c => c.name)).toEqual(['db'])

        await expect(populate('gone')).rejects.toThrow("Could not lookup resource 'gone'")
    })

    it('reads requirement matches and validity', async () => {
        const store = await loadedStore()
        const g = store.getters
        const [db, cache] = g.getDependencies('the_app')

        expect(g.resolveRequirementMatchTitle(db)).toBe('the_db')
        expect(g.requirementMatchIsValid(db)).toBe(true)
        expect(g.requirementMatchIsValid(cache)).toBe(false)
        expect(g.cardDependenciesAreValid('the_app')).toBe(true)
        expect(g.infallibleGetCardTitle('missing')).toBe('missing')
    })

    it('renames the deployment template when asked, staging it', async () => {
        const store = await loadedStore()
        await store.dispatch('populateTemplateResources', {
            projectPath: 'org/wp', templateSlug: 'aws', renameDeploymentTemplate: 'My Copy', syncState: true,
        })
        expect(store.getters.getDeploymentTemplate).toMatchObject({name: 'my-copy', title: 'My Copy', primary: 'the_app', _sourceTemplate: 'aws'})
        const patches = prepared(store)
        expect(patches.DeploymentTemplate['my-copy']).toMatchObject({name: 'my-copy'})
        expect(patches.ApplicationBlueprint.wp.deploymentTemplates).toEqual(['aws', 'my-copy'])
    })

    // KNOWN BUG: renamePrimary assigns to the template the blueprint store resolved,
    // which it froze. Nothing sets the ?rtn= query that supplies it.
    it('cannot rename the primary', async () => {
        const store = await loadedStore()
        await expect(store.dispatch('populateTemplateResources', {projectPath: 'org/wp', templateSlug: 'aws', renamePrimary: 'Main App'}))
            .rejects.toThrow("Cannot assign to read only property 'name'")
    })

    it('reports nothing loaded for an unknown template', async () => {
        const store = await loadedStore()
        await expect(store.dispatch('populateTemplateResources', {projectPath: 'org/wp', templateSlug: null})).resolves.toBe(false)
    })
})

describe('resource types', () => {
    it('offers the configurable types for a requirement, without deprecated ones', async () => {
        const store = await loadedStore()
        const g = store.getters
        const cache = g.getDependencies('the_app')[1]

        expect(g.availableResourceTypesForRequirement(cache).map(t => t.name).sort()).toEqual(['NewCache', 'Redis'])
        expect(g.availableResourceTypesForRequirement(cache, true).map(t => t.name).sort()).toEqual(['NewCache', 'Redis'])
        expect(g.availableResourceTypesForRequirement(null)).toEqual([])
        expect(g.instantiableResourceTypes.map(t => t.name)).not.toContain('OldCache')
    })

    it('prefers a complete type, carrying an icon from either source', async () => {
        const environment = {name: 'prod', primary_provider: {type: 'unfurl.relationships.ConnectsTo.AWSAccount'}, connections: {}, instances: {}}
        const store = await loadedStore({environment})
        store.commit('setResourceTypeDictionary', {environment, dict: {
            DB: {name: 'DB', icon: 'db.svg', _sourceinfo: {incomplete: true}},
            Sub: {name: 'Sub', directives: ['substitute']},
        }})
        const g = store.getters
        expect(g.resolveResourceTypeFromAny('DB')).toMatchObject({extends: ['DB', 'Store'], icon: 'db.svg'})
        expect(g.resolveResourceTypeFromAny('Sub').directives).toEqual(['substitute'])
        expect(g.resolveResourceTypeFromAny('Nope')).toBeNull()
    })

    it('narrows a template\'s input schema by its parent\'s constraint', async () => {
        const store = await loadedStore()
        const g = store.getters
        expect(Object.keys(g.resourceTemplateInputsSchema('the_db').properties)).toEqual(['size'])
        expect(g.resourceTemplateInputsSchema({type: 'DB', name: 'unloaded'}).properties).toHaveProperty('size')
        expect(() => g.resourceTemplateInputsSchema('nope', {strict: true})).toThrow("Resource template 'nope' not found")
    })
})

describe('creating a resource', () => {
    it('creates a node for a requirement, staged as a new template', async () => {
        const store = await loadedStore()
        const cache = store.getters.getDependencies('the_app')[1]

        await store.dispatch('createNodeResource', {
            dependentName: 'the_app', dependentRequirement: 'cache', requirement: cache.constraint,
            name: 'redis1', title: 'Redis', selection: store.getters.resolveResourceTypeFromAny('Redis'),
        })

        const card = store.state.templates.resourceTemplates.redis1
        expect(card).toMatchObject({name: 'redis1', title: 'Redis', __typename: 'ResourceTemplate', dependentName: 'the_app', dependentRequirement: 'cache', metadata: {created_by: 'unfurl-gui'}})
        expect(store.getters.getDependencies('the_app')[1]).toMatchObject({match: 'redis1', completionStatus: 'created'})
        expect(store.getters.getCardsStacked.map(c => c.name)).toEqual(['the_db', 'redis1'])

        const patches = prepared(store)
        expect(patches.ResourceTemplate.redis1).toMatchObject({type: 'Redis', __typename: 'ResourceTemplate'})
        expect(patches.ResourceTemplate.the_app.dependencies.find(d => d.name == 'cache').match).toBe('redis1')
    })

    it('deletes a created node, unmatching its dependent', async () => {
        const store = await loadedStore()
        const cache = store.getters.getDependencies('the_app')[1]
        await store.dispatch('createNodeResource', {
            dependentName: 'the_app', dependentRequirement: 'cache', requirement: cache.constraint,
            name: 'redis1', title: 'Redis', selection: store.getters.resolveResourceTypeFromAny('Redis'),
        })
        store.commit('clearPreparedMutations')

        await store.dispatch('deleteNode', {name: 'redis1', action: 'delete', dependentName: 'the_app', dependentRequirement: 'cache'})

        expect(store.state.templates.resourceTemplates).not.toHaveProperty('redis1')
        expect(store.getters.getDependencies('the_app')[1].match).toBeNull()
        expect(prepared(store).ResourceTemplate.redis1).toBeNull()
    })

    it('forgets a deleted node\'s input statuses', async () => {
        const store = await loadedStore()
        const cache = store.getters.getDependencies('the_app')[1]
        await store.dispatch('createNodeResource', {
            dependentName: 'the_app', dependentRequirement: 'cache', requirement: cache.constraint,
            name: 'redis1', title: 'Redis', selection: store.getters.resolveResourceTypeFromAny('Redis'),
        })
        store.commit('setInputValidStatus', {card: 'redis1', path: 'all', status: 'error'})
        await store.dispatch('deleteNode', {name: 'redis1', action: 'delete', dependentName: 'the_app', dependentRequirement: 'cache'})
        expect(store.getters.getValidationStatuses).not.toHaveProperty('redis1')
    })

    it('connects an environment\'s instance as a read-only copy', async () => {
        const environment = {name: 'prod', connections: {}, instances: {shared_db: {name: 'shared_db', type: 'DB', title: 'Shared DB', properties: [], dependencies: []}}}
        const store = await loadedStore({environment})

        await store.dispatch('connectNodeResource', {dependentName: 'the_app', dependentRequirement: 'cache', externalResource: 'shared_db'})

        expect(store.state.templates.resourceTemplates.__shared_db).toMatchObject({readonly: true, _external: true, title: 'Shared DB', directives: []})
        expect(store.getters.getDependencies('the_app')[1]).toMatchObject({match: '__shared_db', completionStatus: 'connected'})
        expect(prepared(store).ResourceTemplate.__shared_db).toMatchObject({name: '__shared_db'})
    })

    // a type std defines that the blueprint doesn't import, as cloudmapTypes offers it
    const STD = 'https://unfurl.cloud/onecommons/std.git'
    const ELASTICACHE = 'ElastiCache@unfurl.cloud/onecommons/std:aws/cache'
    const placeholder = {
        __typename: 'ResourceType', name: ELASTICACHE, title: 'ElastiCache', extends: [ELASTICACHE, 'Cache'],
        requirements: [], inputsSchema: {}, implementations: ['create'], implementation_requirements: [],
        directives: [], metadata: {},
        _sourceinfo: {file: 'dummy-ensemble.yaml', url: STD, incomplete: true},
    }
    // what std's /types says of it, once std is a repository to export
    const complete = {
        name: ELASTICACHE, title: 'ElastiCache', extends: [ELASTICACHE, 'Cache'], requirements: [], directives: [],
        implementations: ['create'], implementation_requirements: [], metadata: {},
        inputsSchema: {properties: {node_type: {default: 'cache.t3.micro'}}},
        _sourceinfo: {file: 'aws/cache.yaml', url: STD},
    }

    it("creates a library's type it doesn't import, fetched from the library and imported from its module", async () => {
        const store = await loadedStore()
        fetchTypeRepositories.mockImplementation(async repositories => ({
            types: {[ELASTICACHE]: repositories.some(repo => repo.temp && repo.url == STD) ? complete : placeholder},
            nestedTemplatesByPrimary: {},
        }))
        await store.dispatch('fetchTypesForParams', {params: {}})
        const cache = store.getters.getDependencies('the_app')[1]
        const offered = store.getters.availableResourceTypesForRequirement(cache)
        expect(offered.map(t => t.name)).toContain(ELASTICACHE)

        await store.dispatch('createNodeResource', {
            dependentName: 'the_app', dependentRequirement: 'cache', requirement: cache.constraint,
            name: 'cache1', title: 'ElastiCache', selection: offered.find(t => t.name == ELASTICACHE),
        })

        // std became a repository to fetch types from, and the types were fetched again
        expect(fetchTypeRepositories).toHaveBeenLastCalledWith(
            expect.arrayContaining([expect.objectContaining({url: STD, file: 'dummy-ensemble.yaml', temp: true})]),
            expect.objectContaining({cloudmap: false}))
        const card = store.state.templates.resourceTemplates.cache1
        expect(card.type).toBe(ELASTICACHE)
        expect(card._sourceinfo).toEqual({file: 'aws/cache.yaml', url: STD})
        expect(card.directives).toEqual([])
        expect(store.getters.resourceTemplateInputsSchema('cache1').properties).toHaveProperty('node_type')

        // saved with the module to import, not the placeholder's library
        const saved = prepared(store).ResourceTemplate.cache1
        expect(saved).toMatchObject({type: ELASTICACHE, _sourceinfo: {file: 'aws/cache.yaml', url: STD}})
        expect(saved._sourceinfo).not.toHaveProperty('incomplete')
        expect(prepared(store).ResourceTemplate.the_app.dependencies.find(d => d.name == 'cache').match).toBe('cache1')
    })

    it("refuses a library's type the version it fetched doesn't define", async () => {
        const store = await loadedStore()
        fetchTypeRepositories.mockResolvedValue({types: {[ELASTICACHE]: placeholder}, nestedTemplatesByPrimary: {}})
        await store.dispatch('fetchTypesForParams', {params: {}})
        const cache = store.getters.getDependencies('the_app')[1]

        await expect(store.dispatch('createNodeResource', {
            dependentName: 'the_app', dependentRequirement: 'cache', requirement: cache.constraint,
            name: 'cache1', title: 'ElastiCache', selection: placeholder,
        })).rejects.toThrow(`Could not load the type ElastiCache from ${STD}`)

        expect(store.state.templates.resourceTemplates).not.toHaveProperty('cache1')
        expect(store.getters.getDependencies('the_app')[1].match).toBeNull()
        expect(prepared(store).ResourceTemplate?.cache1).toBeUndefined()
    })

    it('refuses to connect nothing', async () => {
        const store = await loadedStore()
        await expect(store.dispatch('connectNodeResource', {dependentName: 'the_app', dependentRequirement: 'cache'}))
            .rejects.toThrow('connectNodeResource must be called with either')
    })
})

describe("connecting another dashboard's deployment from the cloudmap", () => {
    const ODOO_ENSEMBLE = 'git://unfurl.cloud/feb20a/dashboard.git#:environments/aws/onecommons/blueprints/odoo/odoo-aws-1/ensemble.yaml'

    async function storeWithServices() {
        const store = await loadedStore({environment: {name: 'prod', connections: {}, instances: {}}})
        fetchCloudmapServices.mockResolvedValue(cloudmapServices.labelledResponse)
        const cache = store.getters.getDependencies('the_app')[1]
        await store.dispatch('fetchCloudmapConnections', {requirement: cache})
        const services = store.getters.getValidConnections('the_app', cache).filter(c => c._cloudmap)
        return {store, services, service: services.find(s => s.name == 'odoo-aws-1__the_app')}
    }

    it("offers the services of a requirement's type, asked for once a type", async () => {
        const {store, services} = await storeWithServices()
        await store.dispatch('fetchCloudmapConnections', {requirement: store.getters.getDependencies('the_app')[1]})

        expect(fetchCloudmapServices.mock.calls).toEqual([['Cache']])
        // this store's home project isn't the fixture's, so home-odoo is another dashboard's too
        expect(services.map(s => s.name)).toEqual(['home-odoo__the_app', 'odoo-aws-1__the_app'])
    })

    it('connects one as a copy importing its root node, sending the ensemble it imports from', async () => {
        const {store, service} = await storeWithServices()
        await store.dispatch('connectNodeResource', {dependentName: 'the_app', dependentRequirement: 'cache', cloudmapInstance: service})

        expect(store.getters.getDependencies('the_app')[1]).toMatchObject({match: '__odoo-aws-1__the_app', completionStatus: 'connected'})
        // as sent: the serializers run in normalizePatches, after prepared() returns
        const patches = prepared(store)
        store.commit('normalizePatches')
        const ODOO = 'Odoo@unfurl.cloud/onecommons/blueprints/odoo'
        expect(JSON.parse(JSON.stringify(patches.ResourceTemplate['__odoo-aws-1__the_app']))).toEqual({
            __typename: 'ResourceTemplate',
            name: '__odoo-aws-1__the_app',
            title: 'Odoo (example.com/oodo)',
            type: ODOO,
            directives: ['select'],
            imported: 'odoo-aws-1:the_app',
            metadata: {extends: [ODOO, 'Cache']},
            _sourceinfo: {file: 'ensemble-template.yaml#spec/service_template', url: 'https://unfurl.cloud/onecommons/blueprints/odoo.git', incomplete: true},
            _importinfo: {url: ODOO_ENSEMBLE},
        })
    })

    it('offers none outside the deployment editor', async () => {
        const {store} = await storeWithServices()
        store.commit('setContext', 'environment')
        expect(store.getters.getValidConnections('the_app', store.getters.getDependencies('the_app')[1]).filter(c => c._cloudmap)).toEqual([])
    })

    // the copy's type is a cloudmap stub, or nothing this page has loaded
    it.each([['unresolved', false], ['an incomplete stub', true]])('renders the connected copy with its type %s', async (_, withStub) => {
        const {store, service} = await storeWithServices()
        if(withStub) {
            const stub = {name: service.type, extends: [service.type, 'Cache'], _sourceinfo: {...service._sourceinfo}, implementations: ['connect', 'create'], directives: ['substitute'], inputsSchema: {}, requirements: []}
            store.commit('setResourceTypeDictionary', {environment: 'prod', dict: {...store.state.environments.resourceTypeDictionaries.prod, [service.type]: stub}})
        }
        await store.dispatch('connectNodeResource', {dependentName: 'the_app', dependentRequirement: 'cache', cloudmapInstance: service})
        const name = '__odoo-aws-1__the_app'
        const g = store.getters

        expect(g.requirementMatchIsValid(g.getDependencies('the_app')[1])).toBe(true)
        expect(() => [g.cardIsValid(name), g.getCardType(name), g.resourceTemplateInputsSchema(name)]).not.toThrow()
        expect(g.getCardsStacked.map(c => c.name)).toContain(name)
    })

    it("names the copy apart from another dashboard's deployment of the same name, and reuses its own", async () => {
        const {store, service} = await storeWithServices()
        const connect = cloudmapInstance => store.dispatch('connectNodeResource', {dependentName: 'the_app', dependentRequirement: 'cache', cloudmapInstance})
        const other = {...service, imported: 'odoo-aws-1:the_app', _cloudmap: {...service._cloudmap, ensemble: 'git://example.com/other/dashboard.git#:environments/aws/x/odoo-aws-1/ensemble.yaml'}}
        await connect(service)
        await connect(service)
        await connect({...other, imported: 'odoo-aws-1x:the_app'})

        expect(Object.keys(prepared(store).ResourceTemplate).filter(name => name.startsWith('__odoo')).sort())
            .toEqual(['__odoo-aws-1__the_app', '__odoo-aws-1__the_app2'])
    })
})

describe('editing properties', () => {
    it('stages a changed property', async () => {
        const store = await loadedStore()
        await store.dispatch('updateProperty', {deploymentName: 'aws', templateName: 'the_db', propertyName: 'size', propertyValue: 'large'})
        expect(store.getters.lookupCardPropertyValue('the_db', 'size')).toBe('large')
        expect(prepared(store).ResourceTemplate.the_db.properties).toEqual([{name: 'size', value: 'large'}])
    })

    it('sets a nested value along a property path, and skips one unchanged', async () => {
        const store = await loadedStore()
        const set = port => store.dispatch('updateProperty', {deploymentName: 'aws', templateName: 'the_db', propertyName: 'port', propertyPath: ['opts', 'net'], propertyValue: port})
        await set(5432)
        expect(store.getters.lookupCardPropertyValue('the_db', 'opts')).toEqual({net: {port: 5432}})
        await set(5432)
        expect(store.state.updates.preparedMutations).toHaveLength(1)
    })

    // a form writing back the value it loaded made an untouched page "unsaved"
    it('skips an unchanged top-level property', async () => {
        const store = await loadedStore()
        await store.dispatch('updateProperty', {deploymentName: 'aws', templateName: 'the_db', propertyName: 'size', propertyValue: 'small'})
        expect(store.state.updates.preparedMutations).toHaveLength(0)
    })

    it('debounces, keeping only the last change', async () => {
        jest.useFakeTimers()
        try {
            const store = await loadedStore()
            store.dispatch('updateProperty', {deploymentName: 'aws', templateName: 'the_db', propertyName: 'size', propertyValue: 'a', debounce: 100})
            store.dispatch('updateProperty', {deploymentName: 'aws', templateName: 'the_db', propertyName: 'size', propertyValue: 'b', debounce: 100})
            await jest.advanceTimersByTimeAsync(150)
            expect(store.getters.lookupCardPropertyValue('the_db', 'size')).toBe('b')
            expect(store.state.updates.preparedMutations).toHaveLength(1)
        } finally {
            jest.useRealTimers()
        }
    })

    describe('when the page changes before a debounced save runs', () => {
        const edit = (store, slug, templateName) => {
            store.dispatch('updateProperty', {deploymentName: slug, templateName, propertyName: 'size', propertyValue: 'late', debounce: 100})
            store.dispatch('updateCardInputValidStatus', {card: {name: templateName}, status: 'missing', debounce: 100})
        }
        beforeEach(() => jest.useFakeTimers())
        afterEach(() => jest.useRealTimers())

        it('drops the save if its resource is gone', async () => {
            const store = await loadedStore()
            const errors = []
            edit(store, 'aws', 'the_db')
            const unsubscribe = store.subscribeAction({error: (action, state, e) => errors.push(e.message)})
            store.commit('resetTemplateResourceState')
            await jest.advanceTimersByTimeAsync(150)
            unsubscribe()
            expect(errors).toEqual([])
            expect(store.state.updates.preparedMutations).toHaveLength(0)
            expect(store.state.templates.inputValidationStatus).toEqual({})
        })

        it('drops the save if another page has a resource of the same name', async () => {
            const store = await loadedStore()
            const {the_db} = store.state.templates.resourceTemplates
            edit(store, 'aws', 'the_db')
            store.commit('resetTemplateResourceState')
            store.commit('updateLastFetchedFrom', {environmentName: 'prod', noPrimary: true})
            store.commit('setContext', 'environment')
            store.commit('createTemplateResource', the_db)
            await jest.advanceTimersByTimeAsync(150)
            expect(store.getters.lookupCardPropertyValue('the_db', 'size')).toBe('small')
            expect(store.state.updates.preparedMutations).toHaveLength(0)
            expect(store.state.templates.inputValidationStatus).toEqual({})
        })

        it('keeps the save if the same page reloads its resources', async () => {
            const store = await loadedStore()
            const {the_db} = store.state.templates.resourceTemplates
            edit(store, 'aws', 'the_db')
            store.commit('resetTemplateResourceState')
            store.commit('createTemplateResource', the_db)
            await jest.advanceTimersByTimeAsync(150)
            expect(store.getters.lookupCardPropertyValue('the_db', 'size')).toBe('late')
        })
    })

    it('tracks input validity per card', async () => {
        const store = await loadedStore()
        const g = store.getters
        expect(g.cardInputsAreValid('the_db')).toBe(true)

        await store.dispatch('updateCardInputValidStatus', {card: {name: 'the_db'}, status: 'missing'})
        expect(g.cardInputsAreValid('the_db')).toBe(false)
        expect(g.cardIsValid('the_app')).toBe(false)
        expect(g.deployTooltip).toBe('Some components are missing inputs')

        store.commit('setInputValidStatus', {card: 'the_db', path: 'all', status: 'error'})
        expect(g.deployTooltip).toBe('Some components have missing or invalid values')

        store.commit('setInputValidStatus', {card: 'the_db', path: 'all', status: 'valid'})
        store.commit('setInputValidStatus', {card: 'the_app', path: 'all', status: 'valid'})
        expect(g.deployTooltip).toBeNull()
    })
})

describe('visibility', () => {
    it('hides a template by its own visibility, or inherited from its constraint', async () => {
        const store = await loadedStore()
        const g = store.getters
        expect(g.cardIsHidden('the_db')).toBe(false)

        store.commit('createTemplateResource', {...store.state.templates.resourceTemplates.the_db, visibility: 'hidden'})
        expect(g.cardIsHidden('the_db')).toBe(true)
        expect(g.getCardsStacked).toEqual([])
        expect(g.getHiddenCardsStacked.map(c => c.name)).toEqual(['the_db'])
        expect(g.getHiddenCardsInTopology('the_app').map(c => c.name)).toEqual(['the_db'])
        expect(g.constraintIsHidden('the_app', 'db')).toBe(true)
    })

    it('groups cards by topology namespace', async () => {
        const store = await loadedStore()
        expect(store.getters.getCardsInTopology('the_app').map(c => c.name)).toEqual(['the_db'])
        expect(store.getters.getCardsInTopology('other')).toEqual([])
    })
})

describe('the environment editor', () => {
    it('shows an environment\'s instances, and its primary provider', async () => {
        const environment = {name: 'prod', connections: {}, instances: {dns: {name: 'dns', type: 'DB', properties: [], dependencies: []}}}
        const store = await loadedStore({environment})
        store.commit('setProjectState', {key: 'ResourceTemplate', value: {primary_provider: {name: 'primary_provider', type: 'unfurl.relationships.ConnectsTo.AWSAccount', properties: [{name: 'region'}]}}})

        await store.dispatch('populateEnvironmentResources', {resourceTemplates: [{name: 'dns'}, {name: 'primary_provider'}], environmentName: 'prod'})

        const g = store.getters
        expect(g.getCurrentContext).toBe('environment')
        expect(g.getCurrentEnvironmentName).toBe('prod')
        expect(g.getCardsStacked.map(c => c.name)).toEqual(['dns'])
        expect(store.state.templates.resourceTemplates.primary_provider).toMatchObject({title: 'Primary Provider', properties: [], _permanent: true})
    })
})

describe('mutations', () => {
    it('references a template from its dependent, and removes the reference', async () => {
        const store = await loadedStore()
        store.commit('createReference', {dependentName: 'the_app', dependentRequirement: 'cache', resourceTemplate: {name: 'c1'}, fieldsToReplace: {completionStatus: 'created'}, constraintFieldsToReplace: {extra: 1}})
        let cache = store.state.templates.resourceTemplates.the_app.dependencies[1]
        expect(cache).toMatchObject({match: 'c1', completionStatus: 'created', constraint: {extra: 1}})

        store.commit('deleteReference', {dependentName: 'the_app', dependentRequirement: 'cache'})
        cache = store.state.templates.resourceTemplates.the_app.dependencies[1]
        expect(cache).toMatchObject({match: null, completionStatus: null, _valid: false, constraint: {match: null}})
    })

    it('adds an unknown property rather than dropping it', async () => {
        const store = await loadedStore()
        store.commit('templateUpdateProperty', {templateName: 'the_db', propertyName: 'extra', propertyValue: 1})
        expect(store.getters.getCardProperties('the_db')).toEqual([{name: 'size', value: 'small'}, {name: 'extra', value: 1}])
    })

    it('resets to an empty editor', async () => {
        const store = await loadedStore()
        store.commit('resetTemplateResourceState')
        expect(store.state.templates.resourceTemplates).toEqual({})
        expect(store.getters.getPrimaryCard).toEqual({})
    })
})

describe('removal planning', () => {
    it('removes generated dependencies along with their only dependent', async () => {
        const store = await loadedStore()
        const cache = store.getters.getDependencies('the_app')[1]
        await store.dispatch('createNodeResource', {
            dependentName: 'the_app', dependentRequirement: 'cache', requirement: cache.constraint,
            name: 'redis1', title: 'Redis', selection: store.getters.resolveResourceTypeFromAny('Redis'),
        })
        expect(store.getters.dependenciesRemovableWith('the_app')).toEqual(['redis1'])
        expect(store.getters.directAncestors('redis1').map(c => c.name)).toEqual(['the_app'])
    })
})

describe('environment lookups', () => {
    it('reads a variable from the environment, then shared ones', async () => {
        const environment = {name: 'prod', connections: {}, instances: {}}
        const store = await loadedStore({environment})
        store.commit('setVariablesByEnvironment', {prod: {A: 'p'}, '*': {B: 's'}})
        expect(store.getters.lookupEnvironmentVariable('A')).toBe('p')
        expect(store.getters.lookupEnvironmentVariable(['B'])).toBe('s')
        expect(store.getters.getCurrentEnvironment.name).toBe('prod')
    })

    it('scopes repositories to the blueprint and environment', async () => {
        const environment = {name: 'prod', connections: {}, instances: {}, repositories: {std: {url: 'https://unfurl.cloud/onecommons/std.git'}}}
        const store = await loadedStore({environment})
        expect(store.getters.repositoryInScope({url: 'https://unfurl.cloud/onecommons/std.git'})).toBe(true)
        expect(store.getters.repositoryInScope({url: 'https://unfurl.cloud/other/x.git'})).toBe(false)
        // a path that isn't a URL reads as no repository, so it matches only another such path
        expect(store.getters.repositoryInScope({url: '/local/path'})).toBe(false)
    })
})

describe('fetching types for params', () => {
    it('sends the params to the blueprint repositories as well as the environment', async () => {
        const environment = {name: 'prod', connections: {}, instances: {}}
        const store = await loadedStore({environment})
        fetchTypeRepositories.mockClear()

        await store.dispatch('fetchTypesForParams', {params: {implementation_requirements: ['P']}})

        // an environment with no connections: the generic fallback
        const params = {implementation_requirements: ['P'], connections: ['unfurl.relationships.ConnectsTo.ComputeMachines']}
        expect(fetchTypeRepositories.mock.calls.map(([, params]) => params)).toEqual([params, params])
    })

    it("asks the cloudmap only for blueprints the environment's connections can implement", async () => {
        const AWS = 'unfurl.relationships.ConnectsTo.AWSAccount'
        const environment = {name: 'prod', connections: {primary_provider: {name: 'primary_provider', type: AWS}}, instances: {}}
        const store = await loadedStore({environment})
        fetchTypeRepositories.mockClear()

        await store.dispatch('fetchTypesForParams', {params: {}})

        expect(fetchTypeRepositories.mock.calls.map(([, params]) => params.connections)).toEqual([[AWS], [AWS]])
    })
})

describe('fetching the deployment a template imports from', () => {
    async function storeWithDeployPaths() {
        const store = await loadedStore({environment: {name: 'prod', connections: {}, instances: {}}})
        store.commit('setDeploymentPaths', [{name: 'environments/prod/org/wp/shop', environment: 'prod'}])
        unfurlServerExport.mockClear()
        return store
    }

    it("fetches one of the home project's deployments", async () => {
        const store = await storeWithDeployPaths()
        await store.dispatch('fetchDeploymentIfNeeded', {imported: 'shop:db'}).catch(() => {})
        expect(unfurlServerExport).toHaveBeenCalledWith(expect.objectContaining({format: 'deployment'}))
    })

    it("leaves an import from another project's ensemble alone", async () => {
        const store = await storeWithDeployPaths()
        await store.dispatch('fetchDeploymentIfNeeded', {imported: 'odoo-aws-1:the_app'})
        expect(unfurlServerExport).not.toHaveBeenCalled()
    })
})

describe('auto-created dependencies', () => {
    // a required queue with one implementation that asks nothing of the user
    const withQueue = () => {
        const root = exportRoot()
        root.ResourceType.App.requirements.push({name: 'queue', resourceType: 'Queue', min: 1, max: 1})
        root.ResourceType.Rabbit = {name: 'Rabbit', extends: ['Queue'], implementations: ['create'], implementation_requirements: [], inputsSchema: {properties: {}}, requirements: [], metadata: {}}
        root.ResourceTemplate.the_app.dependencies.push({name: 'queue', match: null, constraint: {name: 'queue', resourceType: 'Queue', min: 1, max: 1, visibility: 'visible'}})
        return root
    }

    it('creates a hidden node for a required dependency with one inputless type', async () => {
        const store = await loadedStore({root: withQueue()})
        expect(store.state.templates.resourceTemplates['queue-for-the_app']).toMatchObject({visibility: 'hidden', type: 'Rabbit', dependentName: 'the_app'})
        expect(store.getters.getDependencies('the_app')[2].match).toBe('queue-for-the_app')
    })

    // its inputs are unknown until it's picked and fetched from its repository
    it("leaves it to the user when the one type is a cloudmap placeholder", async () => {
        const root = withQueue()
        root.ResourceType.Rabbit = {...root.ResourceType.Rabbit, inputsSchema: {}, directives: ['substitute'], _sourceinfo: {url: 'https://x/rabbit.git', file: 'ensemble-template.yaml', incomplete: true}}
        const store = await loadedStore({root})
        expect(store.state.templates.resourceTemplates).not.toHaveProperty('queue-for-the_app')
    })

    it('leaves it to the user when the type has inputs', async () => {
        const root = withQueue()
        root.ResourceType.Rabbit.inputsSchema.properties.vhost = {}
        const store = await loadedStore({root})
        expect(store.state.templates.resourceTemplates).not.toHaveProperty('queue-for-the_app')
    })
})

describe('the deployment page', () => {
    const deployed = () => {
        const root = exportRoot()
        root.Resource = {
            app_r: {name: 'app_r', __typename: 'Resource', template: 'the_app', attributes: [{name: 'title', value: 'Blog'}], connections: [{name: 'db', target: 'db_r'}]},
            db_r: {name: 'db_r', __typename: 'Resource', template: 'the_db', attributes: [], connections: []},
            log_r: {name: 'log_r', __typename: 'Resource', template: 'the_db', attributes: [], connections: [], visibility: 'hidden'},
        }
        root.Deployment = {dep1: {name: 'dep1', __typename: 'Deployment', deploymentTemplate: 'aws', primary: 'app_r', workflow: 'deploy'}}
        return root
    }

    it('shows a deployment\'s resources, the primary aside and hidden ones left out', async () => {
        const store = await loadedStore({root: deployed()})
        await store.dispatch('populateDeploymentResources', {deployment: store.getters.getDeployment, environmentName: 'prod'})
        const g = store.getters
        expect(g.getDeploymentTemplate).toMatchObject({name: 'dep1', primary: 'app_r', __typename: 'Deployment'})
        expect(g.primaryCardProperties).toEqual([{name: 'title', value: 'Blog'}])
        expect(g.getCardsStacked.map(c => c.name)).toEqual(['db_r'])
        expect(g.getCardType('db_r')).toBe('DB')
        expect(g.getDependencies('app_r')).toMatchObject([{name: 'db', target: 'db_r'}])
    })

    it('refuses a deployment whose template it cannot find', async () => {
        const store = await loadedStore({root: deployed()})
        await expect(store.dispatch('populateDeploymentResources', {deployment: {__typename: 'Deployment', deploymentTemplate: 'nope'}}))
            .rejects.toMatchObject({message: "Could not lookup deployment blueprint 'nope'", flash: true})
    })
})

describe('reading the dependency graph', () => {
    it('lists displayable dependencies, surfacing ones buried under a hidden card', async () => {
        const root = exportRoot()
        root.ResourceTemplate.the_db.visibility = 'hidden'
        root.ResourceTemplate.the_db.dependencies = [{name: 'disk', match: null, constraint: {name: 'disk', resourceType: 'Disk', min: 0, max: 1, visibility: 'visible'}}]
        const store = await loadedStore({root})
        const shown = store.getters.getDisplayableDependenciesByCard('the_app')
        expect(shown.map(({card, dependency, buried}) => [card.name, dependency.name, !!buried])).toEqual([
            // the db constraint is hidden with the template it matches
            ['the_db', 'disk', true], ['the_app', 'cache', false],
        ])
    })

    it('finds the titles under a match: shown ones, and through the rest', async () => {
        const store = await loadedStore()
        expect(store.getters.resolveRequirementMatchChildren('the_app')).toEqual([])
        store.commit('createReference', {dependentName: 'the_app', dependentRequirement: 'db', resourceTemplate: {name: 'the_db'}, fieldsToReplace: {completionStatus: 'created'}})
        expect(store.getters.resolveRequirementMatchChildren('the_app')).toEqual(['the_db'])
    })

    it('reads children of mutually dependent templates', async () => {
        const store = await loadedStore()
        store.state.templates.resourceTemplates.the_db.dependencies = [{name: 'x', match: 'the_app', constraint: {name: 'x', visibility: 'visible'}}]
        expect(store.getters.resolveRequirementMatchChildren('the_db')).toEqual([])
    })

    it('reads a template\'s dependent', async () => {
        const store = await loadedStore()
        store.commit('createReference', {dependentName: 'the_db', dependentRequirement: 'x', resourceTemplate: {name: 'the_app'}})
        expect(store.getters.getDependent('the_db')).toMatchObject({name: 'the_app'})
        expect(store.getters.getParentDependency('the_db')).toMatchObject({name: 'the_db'})
        expect(store.getters.getDependent('the_app')).toBeNull()
    })

    it('offers templates of the right type with room left as connections', async () => {
        const store = await loadedStore()
        const db = store.getters.getDependencies('the_app')[0]
        expect(store.getters.getValidConnections('the_app', {...db, _utilization: 0}).map(t => t.name)).toEqual(['the_db'])
        // the db requirement already uses the_db's one slot
        expect(store.getters.getCardUtilization('the_db')).toBe(1)
        expect(store.getters.getValidConnections('the_app', {...db, _utilization: 1})).toEqual([])
        expect(store.getters.getValidConnections('missing', db)).toBeNull()
    })
})
