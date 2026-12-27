import axios from '~/lib/utils/axios_utils'
import graphqlClient from 'oc/graphql_shim'
import {fetchCommit, fetchProjectInfo} from 'oc_vue_shared/client_utils/projects'
import deploymentInfo from './deployment-info'
import DeploymentItem from './deployment-info/deployment-item'

jest.mock('~/lib/utils/axios_utils', () => ({__esModule: true, default: {post: jest.fn()}}))
jest.mock('oc/graphql_shim', () => ({__esModule: true, default: {query: jest.fn()}}))
jest.mock('oc_vue_shared/client_utils/projects', () => ({fetchCommit: jest.fn(), fetchProjectInfo: jest.fn()}))

const {mutations, actions, getters} = deploymentInfo

beforeEach(() => { window.gon = {} })

describe('DeploymentItem', () => {
    const item = (extra = {}) => new DeploymentItem({
        projectPath: 'org/dash',
        environment: {name: 'prod'},
        deployment: {name: 'app', title: 'App', __typename: 'Deployment', projectPath: 'org/bp', workflow: 'deploy', status: 1, deployTime: '2026-01-02T03:04:05Z'},
        application: {blueprintPath: 'bp'},
        deployPath: {project_id: 7, pipelines: [{id: 1, commit_id: 'c1'}, {id: 2, commit: {id: 'c2'}}]},
        pipeline: {id: 2, commit: {id: 'c2'}, variables: {WORKFLOW: 'deploy'}},
        job: {id: 9, status: 'FAILED', cancelable: true},
        ...extra,
    })

    it('links to the job and its artifacts', () => {
        const i = item()
        expect(i.consoleLink).toBe('/org/dash/-/jobs/9')
        expect(i.artifactsLink).toBe('/org/dash/-/jobs/9/artifacts/browse')
        expect(i.rawLink).toBe('/org/dash/-/jobs/9/raw')
        expect(i.cancelLink).toBe('/org/dash/-/jobs/9/cancel')
        expect(item({job: null}).consoleLink).toBeUndefined()
    })

    it('reads the job status', () => {
        expect(item()).toMatchObject({jobStatus: 'failed', jobStatusIsUnsuccessful: true, jobStatusMessage: '(Failed)'})
        expect(item({job: {status: 'CANCELED'}}).jobStatusMessage).toBe('(Canceled)')
        expect(item({job: {status: 'SUCCESS'}})).toMatchObject({jobStatusIsUnsuccessful: false, jobStatusMessage: ''})
    })

    it('reads the deployment\'s state', () => {
        expect(item()).toMatchObject({isDeployed: true, isUndeployed: false, isRunning: true, isDraft: false, isEditable: false, pipelineWorkflow: 'deploy', projectId: 7, commitId: 'c2'})
        expect(item({deployment: {__typename: 'DeploymentTemplate', name: 'd'}, pipeline: null})).toMatchObject({isDraft: true, isEditable: true, isDeployed: false})
        expect(item({deployment: {name: 'a', workflow: 'undeploy'}})).toMatchObject({isUndeployed: true, isRunning: false})
    })

    it('has failed when its last job did, or without one when its deploy left an error', () => {
        const failed = (deployment, extra) => item({deployment: {name: 'a', ...deployment}, ...extra}).isFailed
        const local = {pipeline: null, job: null}
        expect(failed({workflow: 'deploy', status: 3}, local)).toBe(true)
        expect(failed({workflow: 'deploy', status: 1}, local)).toBe(false)
        expect(failed({workflow: 'undeploy', status: 3}, local)).toBe(false)
        expect(failed({}, local)).toBe(false)
        expect(failed({workflow: 'deploy', status: 3}, {job: {status: 'SUCCESS'}})).toBe(false)
        expect(failed({workflow: 'deploy', status: 3}, {})).toBe(true)
        expect(item().isFailed).toBe(false)
    })

    it('formats when it was created', () => {
        const i = item()
        expect(i.createdAt.toISOString()).toBe('2026-01-02T03:04:05.000Z')
        expect(i.createdAtText).toBe(`${i.createdAtDate} ${i.createdAtTime}`)
        expect(item({deployment: {name: 'a'}}).createdAtText).toBe('')
    })

    it('links to the read-only and editable views', () => {
        const i = item({deployment: {name: 'app', title: 'App', projectPath: 'org/bp', blueprintPath: 'bp', branch: 'dev', __typename: 'DeploymentTemplate'}, pipeline: null})
        expect(i.readonlyLink).toBe('/org/dash/-/deployments/prod/app')
        expect(i.editableLink).toBe('/org/bp/-/overview/deployment-drafts/org%2Fdash/prod/app?fn=App&blueprintPath=bp&bprev=dev')
        expect(i.viewableLink).toBe(i.editableLink)
        expect(i.viewableTo.to.params).toEqual({name: 'app', environment: 'prod'})
    })

    it('fetches the commit of the pipeline asked for, once', async () => {
        fetchCommit.mockImplementation(async (projectId, id) => ({id}))
        const i = item()

        await expect(i.getCommit(0)).resolves.toEqual({id: 'c1'})
        await expect(i.getCommit(1)).resolves.toEqual({id: 'c2'})
        await i.getCommit(0)

        expect(fetchCommit.mock.calls).toEqual([[7, 'c1'], [7, 'c2']])
    })

    it('fetches the last pipeline\'s commit by default', async () => {
        fetchCommit.mockImplementation(async (projectId, id) => ({id}))
        await expect(item().getCommit()).resolves.toEqual({id: 'c2'})
    })

    it('has no commit without pipelines, or when the fetch fails', async () => {
        await expect(item({deployPath: {project_id: 7, pipelines: []}}).getCommit()).resolves.toBeNull()
        fetchCommit.mockRejectedValue(new Error('404'))
        await expect(item().getCommit(0)).resolves.toBeNull()
    })

    it('links to the upstream pipeline', async () => {
        fetchProjectInfo.mockResolvedValue({path_with_namespace: 'org/bp'})
        const i = item({pipeline: {id: 2, upstream_pipeline_id: 5, upstream_project_id: 3}})
        await expect(i.getUpstreamPipelineLink()).resolves.toBe('/org/bp/-/pipelines/5')
        await expect(item().getUpstreamPipelineLink()).resolves.toBeUndefined()
    })

    it('cancels a cancelable job, and refuses one that is not', async () => {
        await item().cancelJob()
        expect(axios.post).toHaveBeenCalledWith('/org/dash/-/jobs/9/cancel')
        await expect(item({job: {id: 3, cancelable: false}}).cancelJob()).rejects.toThrow('Job 3 is not cancelable')
    })

    it('unschedules a scheduled autostop', async () => {
        const i = item({autostopJob: {id: 11, status: 'SCHEDULED', scheduledAt: '2026-02-01T00:00:00Z'}})
        expect(i.autostopScheduled.toISOString()).toBe('2026-02-01T00:00:00.000Z')
        await i.cancelAutostop()
        expect(axios.post).toHaveBeenCalledWith('/org/dash/-/jobs/11/unschedule')
        await expect(item().cancelAutostop()).rejects.toThrow('is not cancelable')
    })

    it('is renamable unless generated or at the blueprint\'s own path', () => {
        expect(item().isRenamable).toBe(true)
        expect(item({deployment: {name: 'a', source: '__generated'}}).isRenamable).toBe(false)
        expect(item({deployPath: 'bp'}).isRenamable).toBe(false)
    })

    it('reads incremental deploys from the deploy path', () => {
        expect(item({deployPath: {incremental_deploy: true}}).isIncremental).toBe(true)
        expect(item().isIncremental).toBe(false)
    })
})

describe('the deployment-info store', () => {
    const jobs = {1: {id: '10', status: 'SUCCESS'}, 2: {id: '20', status: 'SCHEDULED'}}
    const context = (deployPath) => {
        const state = deploymentInfo.state()
        mutations.setJobsByPipelineId(state, jobs)
        const g = {jobByPipelineId: getters.jobByPipelineId(state)}
        return {
            state,
            getters: g,
            commit: jest.fn((name, payload) => mutations[name]?.(state, payload)),
            rootGetters: {lookupDeployPath: () => deployPath, getHomeProjectPath: 'org/dash', getCurrentNamespace: 'org'},
        }
    }
    const items = [{context: {environment: {name: 'prod'}, deployment: {name: 'app'}, application: {}}}]

    it('records an item per deployment with its latest active pipeline and job', () => {
        const ctx = context({pipelines: [{id: 1}, {id: 2, variables: {WORKFLOW: 'undeploy'}}]})
        actions.populateDeploymentItems(ctx, [...items, ...items, {context: {}}])

        const item = getters.deploymentItemDirect(ctx.state)({environment: 'prod', deployment: {name: 'app'}})
        expect(item).toBeInstanceOf(DeploymentItem)
        expect(item).toMatchObject({projectPath: 'org/dash', namespace: 'org', pipeline: {id: 1}, job: {id: '10'}})
        // a later undeploy that is still only scheduled is the autostop
        expect(item.autostop).toMatchObject({id: 2})
        expect(item.autostopJob).toMatchObject({id: '20'})

        expect(getters.deploymentItemDirect(ctx.state)({environment: 'prod', deployment: 'app'}, 'consoleLink')).toBe('/org/dash/-/jobs/10')
    })

    it('reports a deployment it cannot place', () => {
        const ctx = context(null)
        actions.populateDeploymentItems(ctx, items)
        expect(ctx.commit).toHaveBeenCalledWith('createError', expect.objectContaining({
            message: "@populateDeploymentItems(prod:app): Couldn't look up deploy path for app in prod",
        }), {root: true})
    })

    it('expects an active pipeline in the fork, but not in standalone', () => {
        const ctx = context({pipelines: [{id: 2, variables: {WORKFLOW: 'undeploy'}}]})
        actions.populateDeploymentItems(ctx, items)
        expect(ctx.commit).toHaveBeenCalledWith('createError', expect.objectContaining({message: expect.stringContaining('Active pipeline expected')}), {root: true})

        window.gon.unfurl_gui = true
        const standalone = context({pipelines: [{id: 2, variables: {WORKFLOW: 'undeploy'}}]})
        actions.populateDeploymentItems(standalone, items)
        expect(standalone.commit).not.toHaveBeenCalledWith('createError', expect.anything(), expect.anything())
    })

    // A deploy records its pipeline as it is triggered, and the page it lands
    // on lists the jobs before GitLab has created the pipeline's job.
    it('waits for the job of a pipeline just triggered, rather than reporting it', async () => {
        jest.useFakeTimers()
        try {
            const ctx = {...context({pipelines: [{id: 3}]}), dispatch: jest.fn()}
            actions.populateDeploymentItems(ctx, items)

            expect(ctx.commit).not.toHaveBeenCalledWith('createError', expect.anything(), expect.anything())
            const item = getters.deploymentItemDirect(ctx.state)({environment: 'prod', deployment: {name: 'app'}})
            expect(item).toMatchObject({pipeline: {id: 3}})
            expect(item.job).toBeUndefined()

            await jest.runOnlyPendingTimersAsync()
            expect(ctx.dispatch).toHaveBeenCalledWith('populateJobsList')
            expect(ctx.dispatch).toHaveBeenLastCalledWith('populateDeploymentItems', items)

            // once the job is listed it stops asking
            mutations.setJobsByPipelineId(ctx.state, {3: {id: '30', status: 'RUNNING'}})
            ctx.dispatch.mockClear()
            actions.populateDeploymentItems(ctx, items)
            expect(getters.deploymentItemDirect(ctx.state)({environment: 'prod', deployment: {name: 'app'}}).job).toMatchObject({id: '30'})
            await jest.runOnlyPendingTimersAsync()
            expect(ctx.dispatch).not.toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    // the deploy job is delayed, so for a few seconds GitLab lists it as scheduled
    it('waits for a deploy job that is still scheduled, but not for an autostop', async () => {
        jest.useFakeTimers()
        try {
            const deploy = {...context({pipelines: [{id: 2, variables: {WORKFLOW: 'deploy'}}]}), dispatch: jest.fn()}
            actions.populateDeploymentItems(deploy, items)
            expect(deploy.commit).not.toHaveBeenCalledWith('createError', expect.anything(), expect.anything())
            await jest.runOnlyPendingTimersAsync()
            expect(deploy.dispatch).toHaveBeenCalledWith('populateJobsList')

            const autostop = {...context({pipelines: [{id: 1}, {id: 2, variables: {WORKFLOW: 'undeploy'}}]}), dispatch: jest.fn()}
            actions.populateDeploymentItems(autostop, items)
            await jest.runOnlyPendingTimersAsync()
            expect(autostop.dispatch).not.toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    it('reports a pipeline whose job never appears once its retries are spent', async () => {
        jest.useFakeTimers()
        try {
            const ctx = {...context({pipelines: [{id: 4}]}), dispatch: jest.fn()}
            for(let attempt = 0; attempt < 10; attempt++) {
                actions.populateDeploymentItems(ctx, items)
                await jest.runOnlyPendingTimersAsync()
            }
            expect(ctx.commit).not.toHaveBeenCalledWith('createError', expect.anything(), expect.anything())

            actions.populateDeploymentItems(ctx, items)
            expect(ctx.commit).toHaveBeenCalledWith('createError', expect.objectContaining({message: expect.stringContaining('Active pipeline expected')}), {root: true})
            expect(jest.getTimerCount()).toBe(0)
        } finally {
            jest.useRealTimers()
        }
    })

    it('looks up the jobs of the pipelines the deploy paths name, by ID', async () => {
        graphqlClient.query.mockResolvedValue({data: {project: {
            p0: {id: 'gid://gitlab/Ci::Pipeline/5', jobs: {nodes: [{id: 'gid://gitlab/Ci::Build/50', status: 'RUNNING'}]}},
            // a deleted pipeline comes back as null
            p1: null,
        }}})
        const ctx = context(null)
        ctx.rootGetters.allDeploymentPaths = [{pipelines: [{id: 5}, {id: 6}]}, {pipelines: [{id: 5}]}, {}]

        await actions.populateJobsList(ctx)

        expect(graphqlClient.query).toHaveBeenCalledTimes(1)
        const {query, variables} = graphqlClient.query.mock.calls[0][0]
        expect(variables).toEqual({fullPath: 'org/dash'})
        const text = query.loc.source.body
        expect(text).toContain('p0: pipeline(id: "gid://gitlab/Ci::Pipeline/5")')
        expect(text).toContain('p1: pipeline(id: "gid://gitlab/Ci::Pipeline/6")')
        expect(text).not.toContain('p2:')
        expect(getters.jobByPipelineId(ctx.state)('5')).toEqual({id: '50', status: 'RUNNING'})
    })

    it('splits many pipelines across queries, and asks nothing when there are none', async () => {
        graphqlClient.query.mockResolvedValue({data: {project: {}}})
        const ctx = context(null)
        ctx.rootGetters.allDeploymentPaths = [{pipelines: Array.from({length: 23}, (_, i) => ({id: i + 1}))}]
        await actions.populateJobsList(ctx)
        expect(graphqlClient.query).toHaveBeenCalledTimes(3)

        graphqlClient.query.mockClear()
        const empty = context(null)
        empty.state.jobsLoaded = false
        empty.rootGetters.allDeploymentPaths = []
        await actions.populateJobsList(empty)
        expect(graphqlClient.query).not.toHaveBeenCalled()
        expect(empty.state.jobsLoaded).toBe(true)
    })

    it('before the jobs arrive, shows the latest pipeline with no job, and waits for nothing', () => {
        jest.useFakeTimers()
        const ctx = context({pipelines: [{id: 1}, {id: 3}]})
        ctx.state.jobsByPipelineId = {}
        ctx.state.jobsLoaded = false
        ctx.dispatch = jest.fn()

        actions.populateDeploymentItems(ctx, items)
        jest.runOnlyPendingTimers()

        const item = ctx.state.deploymentItems['prod:app']
        expect(item.pipeline).toEqual({id: 3})
        expect(item.job).toBeUndefined()
        expect(ctx.commit).not.toHaveBeenCalledWith('createError', expect.anything(), expect.anything())
        expect(ctx.dispatch).not.toHaveBeenCalled()
        jest.useRealTimers()
    })
})
