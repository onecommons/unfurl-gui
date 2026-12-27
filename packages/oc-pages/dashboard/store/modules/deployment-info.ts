import type {ActionContext, Module} from '@gitlab/vuex-vue3'
import DeploymentItem from './deployment-info/deployment-item'
import type {DeploymentItemContext} from './deployment-info/deployment-item'
import type {DashboardItem} from './table_data'
import gql from 'graphql-tag'
import graphqlClient from 'oc/graphql_shim'
import _ from 'lodash'
import {freeze} from 'oc_vue_shared/client_utils/misc'

// Pipelines are looked up by ID, the ones the deploy paths name: listing the
// project's pipelines returns only GitLab's first page of them, and a
// deployment whose pipeline fell off it was reported as missing one.
const PIPELINES_PER_QUERY = 10

function lookupPipelinesQuery(pipelineIds: string[]) {
    const fields = pipelineIds.map((id, i) =>
        `p${i}: pipeline(id: "gid://gitlab/Ci::Pipeline/${id}") { id jobs(retried: false) { nodes { id status cancelable scheduledAt } } }`
    ).join('\n')
    return gql(`query lookupJobs($fullPath: ID!) { project(fullPath: $fullPath) { ${fields} } }`)
}

// the deploy paths' pipeline IDs, without repeats
function deployPathPipelineIds(deployPaths: {pipelines?: {id?: unknown}[]}[] | undefined): string[] {
    const ids = new Set<string>()
    for(const dp of deployPaths || []) {
        for(const pipeline of dp.pipelines || []) {
            const id = String(pipeline?.id ?? '')
            if(/^\d+$/.test(id)) ids.add(id)
        }
    }
    return [...ids]
}


// A CI job, as the jobs list query returns it.
interface Job {
    id: string
    status: string
    cancelable?: boolean
    scheduledAt?: string
}

interface State {
    // keyed `${environment}:${deployment}`
    deploymentItems: Record<string, DeploymentItem>
    jobsByPipelineId: Record<string, Job>
    // until the jobs list first arrives, a pipeline without a job isn't one whose job is late
    jobsLoaded: boolean
}

type Named = {name: string} | string | undefined

const state = (): State => ({
    deploymentItems: {},
    jobsByPipelineId: {},
    jobsLoaded: false,
})

const getters = {
    // the item, or with `method` one of its members: called with args, read without
    deploymentItemDirect(state: State) {
        return function({environment, deployment}: {environment: Named, deployment: Named}, method?: string, ...args: unknown[]): any {
            const key = `${(environment as {name?: string})?.name || environment}:${(deployment as {name?: string})?.name || deployment}`
            const item = state.deploymentItems[key] as unknown as Record<string, any> | undefined
            if(item && method) {
                return args.length ? item[method](...args) : item[method]
            }
            return item
        }
    },
    jobByPipelineId(state: State) {
        return function(pipelineId: string | number) {
            return state.jobsByPipelineId[pipelineId]
        }
    }
}

const mutations = {
    setDeploymentItems(state: State, deploymentItems: State['deploymentItems']) {
        state.deploymentItems = deploymentItems
    },
    setJobsByPipelineId(state: State, jobsByPipelineId: State['jobsByPipelineId']) {
        state.jobsByPipelineId = jobsByPipelineId
        state.jobsLoaded = true
    }
}

// A deploy records its pipeline in the deploy path as it is triggered, and the
// page it lands on lists the jobs straight away, often before GitLab has
// created the pipeline's job, or while that delayed job is still scheduled to
// start in a few seconds. Ask again for a while rather than show a
// deployment with no job until the page is reloaded. Counted per pipeline: one
// whose retries are spent never got a job, and is reported as before.
const PENDING_JOB_RETRIES = 10
const PENDING_JOB_RETRY_MS = 3000
const pendingJobRetries: Record<string, number> = {}
let pendingJobTimer: ReturnType<typeof setTimeout> | null = null

const actions = {
    populateDeploymentItems({state, getters, rootGetters, commit, dispatch}: ActionContext<State, any>, items: DashboardItem[]) {
        const dict: State['deploymentItems'] = {}
        const errors: Record<string, boolean> = {}
        const pendingPipelineIds = new Set<string>()
        for(const item of items) {
            let itemKey
            try {
                itemKey = `${item.context.environment!.name}:${item.context.deployment!.name}`
            } catch(e) {continue}
            if(!dict[itemKey] && !errors[itemKey]) {
                const recordDeploymentItem = () => {
                    const context = {} as DeploymentItemContext
                    context.environment = item.context.environment!
                    context.deployment = item.context.deployment!
                    context.application = item.context.application!
                    context.deployPath = rootGetters.lookupDeployPath(context.deployment.name, context.environment.name)
                        || (item.context.cached && {})

                    if(!context.deployPath) throw new Error(`Couldn't look up deploy path for ${context.deployment.name} in ${context.environment.name}`)

                    if(!state.jobsLoaded) {
                        // drawn before the jobs list arrives: the pipeline, and its job once it has
                        context.pipeline = _.last(context.deployPath?.pipelines)
                        context.projectPath = rootGetters.getHomeProjectPath
                        context.namespace = rootGetters.getCurrentNamespace
                        dict[itemKey] = new DeploymentItem(context)
                        return
                    }

                    const [pipeline, jobInfo] = (context.deployPath?.pipelines as DeploymentItemContext['pipeline'][])
                        .map(p => [p, getters.jobByPipelineId(p!.id)] as const)
                        .filter(([_, jobInfo]) => jobInfo && !['SCHEDULED', 'MANUAL'].includes(jobInfo.status))
                        .pop() || []


                    const newest: DeploymentItemContext['pipeline'] = _.last(context.deployPath?.pipelines)
                    const newestJob = newest && getters.jobByPipelineId(newest.id)
                    // a scheduled undeploy is the autostop, which can be days away
                    const startingSoon = newestJob?.status == 'SCHEDULED' && newest?.variables?.WORKFLOW != 'undeploy'
                    const newestPending = !!newest && !window.gon.unfurl_gui && (!newestJob || startingSoon) &&
                        (pendingJobRetries[newest.id] || 0) < PENDING_JOB_RETRIES
                    if(newestPending) pendingPipelineIds.add(String(newest.id))

                    if((context.deployPath?.pipelines?.length || 0) > 0 && !pipeline) {
                        if(newestPending) {
                            context.pipeline = newest
                        } else if(!window.gon.unfurl_gui) {
                            throw new Error('Active pipeline expected, but not found')
                        }
                    }

                    if(pipeline) {
                        const lastPipeline: DeploymentItemContext['pipeline'] = _.last(context.deployPath?.pipelines)

                        if(lastPipeline?.variables?.WORKFLOW == 'undeploy' && pipeline.id != lastPipeline.id) {
                            context.autostop = lastPipeline
                            context.autostopJob = getters.jobByPipelineId(lastPipeline.id)
                        }

                        context.job = jobInfo || getters.jobByPipelineId(lastPipeline?.id)
                        context.pipeline = pipeline  || lastPipeline
                    }

                    context.projectPath = rootGetters.getHomeProjectPath
                    context.namespace = rootGetters.getCurrentNamespace
                    dict[itemKey] = new DeploymentItem(context)
                }

                try {
                    recordDeploymentItem()
                } catch(e) {
                    const {message} = e as Error
                    commit(
                        'createError', {
                            message: `@populateDeploymentItems(${itemKey}): ${message}`,
                            severity: 'major',
                            context: item.context
                    }, {root: true})
                    errors[itemKey] = true
                }
            }
        }
        commit('setDeploymentItems', dict)

        if(pendingPipelineIds.size && !pendingJobTimer) {
            for(const id of pendingPipelineIds) pendingJobRetries[id] = (pendingJobRetries[id] || 0) + 1
            pendingJobTimer = setTimeout(async () => {
                pendingJobTimer = null
                try {
                    await dispatch('populateJobsList')
                } catch(e) {
                    console.error('failed to look up jobs again:', (e as Error).message)
                }
                dispatch('populateDeploymentItems', items)
            }, PENDING_JOB_RETRY_MS)
        }
    },
    async populateJobsList({rootGetters, commit}: ActionContext<State, any>) {
        const newJobsByPipelineId: State['jobsByPipelineId'] = {}

        // #!if !standalone
        const pipelineIds = deployPathPipelineIds(rootGetters.allDeploymentPaths)
        const chunks = _.chunk(pipelineIds, PIPELINES_PER_QUERY)
        const results = await Promise.all(chunks.map(ids => graphqlClient.query({
            query: lookupPipelinesQuery(ids),
            fetchPolicy: 'network-only',
            variables: {fullPath: rootGetters.getHomeProjectPath}
        })))
        for(const result of results) {
            // a pipeline that's been deleted comes back as null
            for(const pipeline of Object.values(result?.data?.project || {}) as any[]) {
                if(!pipeline?.id) continue
                const pipelineId = pipeline.id.split('/').pop()
                for(const job of pipeline.jobs.nodes) {
                    const jobId = job.id.split('/').pop()
                    newJobsByPipelineId[pipelineId] = freeze({...job, id: jobId})
                }
            }
        }
        // #!endif

        commit('setJobsByPipelineId', newJobsByPipelineId)
    }
}

export default {
    state, getters, mutations, actions
} satisfies Module<State, any>
