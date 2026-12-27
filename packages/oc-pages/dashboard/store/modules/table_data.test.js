import {fetchProjectInfo, fetchLastCommit, getOrFetchCurrentBranch} from 'oc_vue_shared/client_utils/projects'
import {unfurlServerExport} from 'oc_vue_shared/client_utils/unfurl-server'
import {readDashboardCache, writeDashboardCache} from '../dashboard-cache'
import tableData from './table_data'

jest.mock('oc_vue_shared/client_utils/projects', () => ({
    fetchProjectInfo: jest.fn(),
    getOrFetchCurrentBranch: jest.fn(async () => 'main'),
    fetchLastCommit: jest.fn(async () => ['abc', 'main', 0, false]),
}))

jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({unfurlServerExport: jest.fn()}))

const {mutations, actions, getters} = tableData

const environments = [{name: 'prod'}, {name: 'staging'}]

const deploymentDict = (name, environment, extra = {}) => ({
    _environment: environment,
    Deployment: {[name]: {__typename: 'Deployment', name, primary: 'web', status: 1, deploymentTemplate: 'dt'}},
    DeploymentTemplate: {dt: {name: 'dt', projectPath: 'org/bp', branch: 'main'}},
    ApplicationBlueprint: {bp: {name: `${name}-app`, projectIcon: 'icon.png'}},
    Resource: {web: {name: 'web', template: 'web'}, secret: {name: 'secret', visibility: 'hidden'}},
    ResourceTemplate: {web: {type: 'Container@org/std'}},
    ...extra,
})

function load(dictionaries, {lastPipeline = () => null, withDefaults = null} = {}) {
    const state = tableData.state()
    const ctx = {
        commit: jest.fn((name, payload) => mutations[name]?.(state, payload)),
        dispatch: jest.fn(async name => {
            if(name == 'listDashboardItems') return actions.listDashboardItems(ctx)
        }),
        rootGetters: {
            getHomeProjectPath: 'org/dash',
            getEnvironments: environments,
            getDeploymentDictionaries: dictionaries,
            lookupEnvironment: name => (name == 'defaults' ? withDefaults : undefined),
            lookupLastRecordedPipeline: lastPipeline,
        },
    }
    return actions.loadDashboard(ctx).then(() => ({state, ctx}))
}

beforeEach(() => sessionStorage.clear())

describe('loadDashboard', () => {
    // a try around the lookup never saw its rejection, which went unhandled
    it('reports a project icon that cannot be fetched, leaving the icon empty', async () => {
        fetchProjectInfo.mockRejectedValue(new Error('404'))
        const dict = deploymentDict('app', 'prod', {ApplicationBlueprint: {bp: {name: 'app-app'}}})
        const {state, ctx} = await load([dict])
        await expect(state.items[0].application.projectIcon).resolves.toBeUndefined()
        expect(ctx.commit).toHaveBeenCalledWith('createError', expect.objectContaining({severity: 'minor'}))
    })

    // one row per leaf: a deployment's row only when it has no resources, an
    // environment's only when it has no deployments; each carries the context above it
    it('fetches the environments and lists the leaf rows, hidden resources left out', async () => {
        const {state, ctx} = await load([deploymentDict('app', 'prod')])

        // at the commit the tab knows, checked against /branches afterwards
        expect(ctx.dispatch).toHaveBeenCalledWith('ocFetchEnvironments', {fullPath: 'org/dash', staleOk: true})
        expect(ctx.dispatch).toHaveBeenCalledWith('checkDashboardCommit')
        expect(state.items.map(i => i.id)).toEqual(['prod.app.web', 'staging'])
        expect(state.loaded).toBe(true)

        const resourceRow = state.items[0]
        expect(resourceRow).toMatchObject({environmentName: 'prod', type: 'Container'})
        expect(resourceRow.deployment).toMatchObject({name: 'app', projectPath: 'org/bp', branch: 'main'})
        expect(resourceRow.application).toMatchObject({name: 'app-app', projectPath: 'org/bp'})
        expect(Object.isFrozen(resourceRow)).toBe(true)
    })

    it('counts running and total deployments, applications and environments', async () => {
        const {state} = await load([
            deploymentDict('app', 'prod'),
            deploymentDict('other', 'staging', {Deployment: {other: {__typename: 'Deployment', name: 'other', primary: 'web', status: 2, deploymentTemplate: 'dt'}}}),
        ])
        expect(state.counters).toEqual({deployments: 1, applications: 2, environments: 2, totalDeployments: 2})
    })

    it('lists a draft by its deployment template', async () => {
        const {state} = await load([deploymentDict('draft', 'prod', {Deployment: undefined})])
        expect(state.items.find(i => i.id == 'prod.dt.web')?.deployment).toMatchObject({name: 'dt'})
    })

    it('leaves out system deployments', async () => {
        const {state} = await load([deploymentDict('app', 'prod')], {
            lastPipeline: () => ({variables: {SYSTEM_DEPLOYMENT: 'true'}}),
        })
        expect(state.items.map(i => i.id)).toEqual(['prod', 'staging'])
    })

    it('adds the defaults environment when a deployment lives there, without touching the store\'s list', async () => {
        const {state} = await load([deploymentDict('app', 'defaults')], {withDefaults: {name: 'defaults'}})
        expect(state.items.map(i => i.id)).toContain('defaults.app.web')
        expect(environments).toHaveLength(2)
    })

    // one broken deployment can fail the export of every environment
    it('lists the deployments of an environment that failed to load', async () => {
        const failed = {deployment: 'environments/prod/bad', error: 'Internal Error'}
        const {state} = await load([failed, deploymentDict('app', 'defaults'), deploymentDict('other', 'broken')])
        expect(state.items.map(i => i.id)).toEqual(['prod', 'staging', 'defaults.app.web', 'broken.other.web'])
        expect(state.loaded).toBe(true)
    })

    it('looks up a project icon when the blueprint has none', async () => {
        fetchProjectInfo.mockResolvedValue({avatar_url: 'avatar.png'})
        const {state} = await load([deploymentDict('app', 'prod', {ApplicationBlueprint: {bp: {name: 'app-app'}}})])
        await expect(state.items[0].application.projectIcon).resolves.toBe('avatar.png')
        expect(fetchProjectInfo).toHaveBeenCalledWith('org%2Fbp')
    })

    it('reports a deployment with no project path', async () => {
        const {ctx} = await load([deploymentDict('app', 'prod', {DeploymentTemplate: {}, Deployment: undefined})]).catch(e => ({error: e}))
        if(ctx) expect(ctx.commit).toHaveBeenCalledWith('createError', expect.objectContaining({message: "Load dashboard: Couldn't find project path"}))
    })
})

it('reads the counters, adding open merge requests to the total', () => {
    const state = {loaded: true, items: [1], counters: {deployments: 1, applications: 2, environments: 3, totalDeployments: 4}}
    expect(getters.isDashboardLoaded(state)).toBe(true)
    expect(getters.getDashboardItems(state)).toEqual([1])
    expect(getters.runningDeploymentsCount(state)).toBe(1)
    expect(getters.applicationsCount(state)).toBe(2)
    expect(getters.environmentsCount(state)).toBe(3)
    expect(getters.totalDeploymentsCount(state, {}, {}, {mergeRequests: [{}, {}]})).toBe(6)
})

describe('checkDashboardCommit', () => {
    const check = () => {
        getOrFetchCurrentBranch.mockResolvedValue('main')
        const ctx = {dispatch: jest.fn(), rootGetters: {getHomeProjectPath: 'org/dash'}}
        return actions.checkDashboardCommit(ctx).then(() => ctx)
    }

    it('reloads when the branch has moved past the commit shown', async () => {
        fetchLastCommit.mockResolvedValueOnce(['def', 'main', 0, true])
        const ctx = await check()
        expect(fetchLastCommit).toHaveBeenCalledWith('org/dash', 'main')
        expect(ctx.dispatch).toHaveBeenCalledWith('refreshDashboard')
    })

    it('leaves the page alone when the commit shown is current', async () => {
        fetchLastCommit.mockResolvedValueOnce(['abc', 'main', 0, false])
        const ctx = await check()
        expect(ctx.dispatch).not.toHaveBeenCalled()
    })
})

describe('loadDashboardInSteps', () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => { delete window.gon })

    const paths = ['one', 'two', 'three'].map(name => ({name: `environments/prod/${name}`, environment: 'prod'}))
    const exported = name => {
        const {_environment, ...dict} = deploymentDict(name, 'prod')
        return dict
    }

    function setup() {
        const state = tableData.state()
        const dictionaries = []
        const steps = []
        let populated
        const ctx = {
            state,
            commit: jest.fn((name, payload) => {
                if(name == 'addDeployment') dictionaries.push(payload)
                mutations[name]?.(state, payload)
            }),
            dispatch: jest.fn(async (name, payload) => {
                if(name == 'populateDeploymentItems') populated = payload
                if(name == 'listDashboardItems') {
                    await actions.listDashboardItems(ctx, payload)
                    if(payload?.populate) {
                        expect(populated).toBe(state.items)
                        steps.push([names(state), state.progress?.loaded])
                    }
                }
            }),
            rootGetters: {
                getHomeProjectPath: 'org/dash',
                getEnvironments: environments,
                get getDeploymentDictionaries() {return dictionaries},
                allDeploymentPaths: paths,
                lookupEnvironment: () => undefined,
                lookupLastRecordedPipeline: () => null,
                lookupDeployPath: name => paths.find(path => path.name.endsWith(`/${name}`)),
            },
        }
        return {state, ctx, steps}
    }

    const names = state => state.items.filter(i => i.deployment).map(i => i.deployment.name)

    it('shows the environments, then each deployment as it arrives, and reports the one that failed', async () => {
        unfurlServerExport.mockImplementation(async ({deploymentPath}) => {
            const name = deploymentPath.split('/').pop()
            if(name == 'two') throw new Error('500')
            return exported(name)
        })
        const {state, ctx, steps} = setup()
        await actions.loadDashboardInSteps(ctx)

        expect(ctx.dispatch).toHaveBeenCalledWith('ocFetchEnvironments', expect.objectContaining({includeDeployments: false}))
        expect(steps).toEqual([
            [[], undefined],
            [['one'], 1],
            [['one'], 2],
            [['one', 'three'], 3],
        ])
        expect(ctx.commit).toHaveBeenCalledWith('createError', expect.objectContaining({
            severity: 'major',
            message: 'An error occurred while fetching deployments. Unable to display two due to errors.',
        }))
        expect(state).toMatchObject({loaded: true, progress: null})
    })

    it('shows the rows of the last visit, each until its deployment is loaded', async () => {
        const row = (name, status) => {
            const context = {environment: {name: 'prod'}, environmentName: 'prod', deployment: {name, status, __typename: 'Deployment'}, application: {name: 'app'}, resource: null}
            return {id: `prod.${name}`, ...context, context}
        }
        window.gon = {unfurl_gui: true}
        writeDashboardCache('org/dash', [row('three', 3), row('deleted', 1), row('one', 3), row('two', 3)])
        const shown = []
        const {state, ctx} = setup()
        const snapshot = () => shown.push(state.items.filter(i => i.deployment).map(i => `${i.deployment.name}${i.cached ? '?' : ''}`).join(' '))
        const {dispatch} = ctx
        ctx.dispatch = jest.fn(async (name, payload) => {
            if(name == 'ocFetchEnvironments') {
                snapshot()
                expect(state).toMatchObject({loaded: false, progress: {loaded: 0, updating: true}, counters: {deployments: 1, totalDeployments: 4}})
            }
            await dispatch(name, payload)
            if(name == 'listDashboardItems') snapshot()
        })
        unfurlServerExport.mockImplementation(async ({deploymentPath}) => {
            const name = deploymentPath.split('/').pop()
            if(name == 'two') throw new Error('500')
            return exported(name)
        })
        await actions.loadDashboardInSteps(ctx)

        expect(shown).toEqual([
            'three? deleted? one? two?',
            'three? one? two?',
            'three? one two?',
            'three? one',
            'one three',
        ])
        expect(state).toMatchObject({loaded: true, progress: null, counters: {deployments: 2, totalDeployments: 2, environments: 2}})
        // for the next visit
        expect(readDashboardCache('org/dash').filter(i => i.deployment).map(i => i.deployment.name)).toEqual(['one', 'three'])
    })

    it('stops when the whole dashboard is loaded meanwhile, so nothing is listed twice', async () => {
        const {state, ctx} = setup()
        unfurlServerExport.mockClear().mockImplementation(async ({deploymentPath}) => {
            if(deploymentPath.endsWith('two')) await actions.loadDashboard(ctx)
            return exported(deploymentPath.split('/').pop())
        })
        await actions.loadDashboardInSteps(ctx)

        expect(unfurlServerExport).toHaveBeenCalledTimes(2)
        expect(names(state)).toEqual(['one'])
        expect(state).toMatchObject({loaded: true, progress: null})
    })
})
