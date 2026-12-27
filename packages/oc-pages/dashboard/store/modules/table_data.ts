import {deepFreeze, freeze} from 'oc_vue_shared/client_utils/misc'
import {fetchProjectInfo, fetchLastCommit, getOrFetchCurrentBranch} from 'oc_vue_shared/client_utils/projects'
import {fetchEnvironmentDeployment, deploymentErrorReport} from 'oc_vue_shared/client_utils/environments'
import type {DeploymentError} from 'oc_vue_shared/client_utils/environments'
import {useImportedStateOnBreakpointOrElse} from 'oc_vue_shared/storage-keys'

import type {ActionContext, Module} from '@gitlab/vuex-vue3'

// The unfurl export JSON; typed loosely until the payload types exist.
type Json = Record<string, any>

interface Counters {
    deployments: number
    applications: number
    environments: number
    totalDeployments: number
}

// One row of the dashboard table: a leaf, carrying the context above it.
export interface DashboardItem {
    id: string
    environment?: Json
    environmentName?: string
    deployment?: Json | null
    application?: Json | null
    resource?: Json | null
    type?: string | null
    context: Omit<DashboardItem, 'id' | 'context'>
}

interface State {
    loaded: boolean
    // while the deployments are loaded one at a time
    progress: {loaded: number, total: number} | null
    counters: Counters
    items: DashboardItem[]
}

const state = (): State => ({
    loaded: false,
    progress: null,
    counters: {deployments: 0, applications: 0, environments: 0, totalDeployments: 0},
    items: []
})

const mutations = {
    setDashboardLoaded(state: State, loaded: boolean) {
        state.loaded = loaded
    },
    setDeploymentsProgress(state: State, progress: State['progress']) {
        state.progress = progress
    },
    setDashboardCounters(state: State, counters: Counters) {
        state.counters = counters
    },
    setDashboardItems(state: State, items: DashboardItem[]) {
        state.items = items
    }
}
const actions = {
    async loadDashboard({commit, dispatch, rootGetters}: ActionContext<State, any>) {
        ++loads
        commit('setDashboardLoaded', false)
        commit('setDeploymentsProgress', null)

        await useImportedStateOnBreakpointOrElse('loadDashboard', async() => {
            await dispatch('ocFetchEnvironments', {fullPath: rootGetters.getHomeProjectPath, staleOk: true});
        })

        await dispatch('listDashboardItems')
        commit('setDashboardLoaded', true)
        dispatch('checkDashboardCommit')
    },

    // Loads the dashboard in steps, for a server that exports every deployment
    // on each load: the environments, then one deployment at a time, listing
    // each as it arrives. Stops if loadDashboard is called meanwhile, since
    // that loads them all.
    async loadDashboardInSteps({commit, dispatch, rootGetters}: ActionContext<State, any>) {
        const load = ++loads
        const fullPath = rootGetters.getHomeProjectPath
        commit('setDashboardLoaded', false)
        await dispatch('ocFetchEnvironments', {fullPath, staleOk: true, includeDeployments: false})
        if(load != loads) return

        const deploymentPaths = rootGetters.allDeploymentPaths || [] // none if the export failed
        const total = deploymentPaths.length
        await dispatch('listDashboardItems', {populate: true})
        commit('setDeploymentsProgress', {loaded: 0, total})

        const branch = await getOrFetchCurrentBranch(encodeURIComponent(fullPath))
        const lastCommitResult = await fetchLastCommit(fullPath, branch)
        const failed: DeploymentError[] = []
        for(const [i, {name: deploymentPath}] of deploymentPaths.entries()) {
            const {deployment, errors} = await fetchEnvironmentDeployment({fullPath, branch, deploymentPath, deploymentPaths, lastCommitResult})
            if(load != loads) return
            failed.push(...errors)
            if(deployment) commit('addDeployment', deployment)
            commit('setDeploymentsProgress', {loaded: i + 1, total})
            await dispatch('listDashboardItems', {populate: true})
        }
        const {message, ...report} = deploymentErrorReport(failed) || {}
        if(message) commit('createError', {message, ...report})
        commit('setDeploymentsProgress', null)
        commit('setDashboardLoaded', true)
        dispatch('checkDashboardCommit')
    },

    listDashboardItems({commit, dispatch, rootGetters}: ActionContext<State, any>, {populate}: {populate?: boolean} = {}) {
        const items: DashboardItem[] = [];
        let deployments = 0
        let applications = 0
        let environmentsCount = 0
        let totalDeployments = 0
        const applicationNames: Record<string, boolean> = {}

        const context: DashboardItem['context'] = {}
        // only a leaf is pushed: called without counters (a resource), or when
        // nothing below bumped the counter since this level took its index
        function pushContext(id: string, iterationCounter?: number, i?: number) {
            if(i == iterationCounter) {
                const item: DashboardItem = {id, ...context, context: {...context}}
                freeze(item.context)
                freeze(item)
                items.push(item)
            }
        }
        let iterationCounter = 0

        /*
         * A copy: getEnvironments hands back state.projectEnvironments itself,
         * so pushing onto it appended 'defaults' to the store for good -- once
         * per loadDashboard, from an action rather than a mutation. Vuex 4's
         * strict mode reports it; the duplicates were there before it did.
         */
        const environments: Json[] = [...rootGetters.getEnvironments]

        // 'defaults' is never in that list, and neither is an environment whose
        // export failed: its deployments may have loaded all the same
        for(const {_environment: name} of rootGetters.getDeploymentDictionaries as Json[]) {
            if(!name || environments.some(env => env.name == name)) continue
            environments.push(rootGetters.lookupEnvironment(name) || {name})
        }

        for(const environment of environments) {
            deepFreeze(environment)
            context.deployment = null; context.application = null; context.resource = null; context.type = null;
            const i = ++iterationCounter
            environmentsCount += 1
            const environmentName = environment.name
            context.environment = environment
            context.environmentName = environmentName
            for(const frozenDeploymentDict of rootGetters.getDeploymentDictionaries.filter((dep: Json) => dep._environment == environmentName) as Json[]) {

                context.deployment = null; context.application = null; context.resource = null; context.type = null;
                let deployment: Json
                let projectPath

                try {
                    projectPath = (Object.values(frozenDeploymentDict.DeploymentTemplate)[0] as Json).projectPath
                } catch(context) {
                    commit('createError', {message: `Load dashboard: Couldn't find project path`, severity: 'minor', context})
                }

                if(frozenDeploymentDict.Deployment && frozenDeploymentDict.Resource[(Object.values(frozenDeploymentDict.Deployment)[0] as Json).primary]) {
                    deployment = {...Object.values(frozenDeploymentDict.Deployment)[0] as Json}
                    const dt = frozenDeploymentDict.DeploymentTemplate[deployment.deploymentTemplate]
                    // ensure that these properties are always available when set
                    deployment.projectPath = dt?.projectPath
                    deployment.branch = dt?.branch
                } else {
                    deployment = Object.values(frozenDeploymentDict.DeploymentTemplate)[0] as Json
                }

                // does not account for delayed pipelines
                // there is no reason to delay a "system deployment" though
                const pipeline = rootGetters.lookupLastRecordedPipeline(deployment.name, environmentName)
                if(pipeline?.variables?.SYSTEM_DEPLOYMENT) {
                    continue
                }

                const i = ++iterationCounter

                const resources = (Object.values(frozenDeploymentDict.Resource || {}) as Json[]).filter(r => r.visibility != 'hidden')

                const deploymentPrimary = resources.find(resource => resource?.name == deployment.primary)

                deepFreeze(deployment)

                if(deployment.__typename == 'Deployment' && deployment.status == 1) {
                    deployments++
                }
                totalDeployments++
                const application: Json = {...Object.values(frozenDeploymentDict['ApplicationBlueprint'])[0] as Json}
                application.projectPath = deployment.projectPath

                if(!application.projectIcon && application.projectPath && application.projectPath != '.') {
                    // the promise's own catch: a try around it never saw the rejection
                    application.projectIcon = fetchProjectInfo(encodeURIComponent(application.projectPath))
                        .then(projectInfo => projectInfo?.avatar_url)
                        .catch(e => {
                            commit('createError', {message: `Load dashboard: Couldn't fetch project icon for ${application.projectPath}`, severity: 'minor', context: e})
                            return undefined
                        })
                }

                deepFreeze(application)

                applicationNames[application.name] = true
                context.application = application
                context.deployment = deployment

                for(const resource of resources) {
                    const i = ++iterationCounter
                    deepFreeze(resource)
                    context.resource = resource

                    context.type = frozenDeploymentDict['ResourceTemplate'][resource.template]?.type?.split('@')?.shift()

                    pushContext([environmentName, deployment.name, resource.name].join('.'))
                }

                pushContext([environmentName, deployment.name].join('.'), iterationCounter, i)
            }
            pushContext(environmentName, iterationCounter, i)
        }
        applications = Object.keys(applicationNames).length

        // on a page already showing, a row can't be drawn before its deployment item exists
        if(populate) dispatch('populateDeploymentItems', items)
        commit('setDashboardItems', items)
        commit('setDashboardCounters', {deployments, applications, environments: environmentsCount, totalDeployments})
    },

    // loadDashboard exports at the commit this tab last saw, without waiting
    // for GitLab's /branches; this asks it afterwards and reloads if the
    // branch has moved on since.
    async checkDashboardCommit({dispatch, rootGetters}: ActionContext<State, any>) {
        const projectPath = rootGetters.getHomeProjectPath
        try {
            const branch = await getOrFetchCurrentBranch(encodeURIComponent(projectPath))
            const [, , , changed] = await fetchLastCommit(projectPath, branch)
            if(changed) await dispatch('refreshDashboard')
        } catch(e) {
            console.error('checkDashboardCommit', e)
        }
    },

    // Reloads what dashboard.vue loads when it mounts, leaving the current data
    // on screen until the new data replaces it. Skipped while the first load or
    // another refresh is still running.
    async refreshDashboard({state, commit, dispatch, rootGetters}: ActionContext<State, any>) {
        if(!state.loaded || refreshing) return
        refreshing = true
        try {
            // the jobs list asks for the pipelines of the deploy paths loadDashboard reads
            await dispatch('loadDashboard')
            await dispatch('populateJobsList')
            await dispatch('populateDeploymentItems', rootGetters.getDashboardItems)
        } catch(e) {
            commit('createError', {message: `Refresh dashboard: ${(e as Error).message}`, severity: 'minor', context: e})
        } finally {
            refreshing = false
        }
    }
}

let refreshing = false
let loads = 0

const getters = {
    isDashboardLoaded(state: State) {return state.loaded},
    deploymentsProgress(state: State) {return state.progress},
    getDashboardItems(state: State) {return state.items},
    runningDeploymentsCount(state: State) {return state.counters.deployments},
    totalDeploymentsCount(state: State, _a: unknown, _b: unknown, rootGetters: any) {return state.counters.totalDeployments + rootGetters.mergeRequests.length},
    environmentsCount(state: State) {return state.counters.environments},
    applicationsCount(state: State) {return state.counters.applications}
}

export default {
    state, getters, mutations, actions
} satisfies Module<State, any>
