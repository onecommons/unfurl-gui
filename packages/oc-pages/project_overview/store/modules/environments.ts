import axios from '~/lib/utils/axios_utils'
import _ from 'lodash'
import type {ActionContext, Module} from '@gitlab/vuex-vue3'
import {lookupCloudProviderAlias, slugify, deepClone as cloneDeep} from 'oc_vue_shared/util'
import {isDiscoverable} from 'oc_vue_shared/client_utils/resource_types'
import {prepareVariables, triggerAtomicDeployment} from 'oc_vue_shared/client_utils/pipelines'
import {awaitQueuedWrite, refreshLatestCommit} from 'oc_vue_shared/client_utils/unfurl-server'
import {toDepTokenEnvKey, patchEnv, fetchEnvironmentVariables} from 'oc_vue_shared/client_utils/envvars'
import {fetchProjectInfo, generateProjectAccessToken, getOrFetchCurrentBranch, getLastCommit, setLastCommit} from 'oc_vue_shared/client_utils/projects'
import type {ProjectInfo} from 'oc_vue_shared/client_utils/projects'
import {fetchEnvironments, shareEnvironmentVariables, fetchDashboardProviders} from 'oc_vue_shared/client_utils/environments'
import {tryResolveDirective} from 'oc_vue_shared/lib'
import {environmentVariableDependencies} from 'oc_vue_shared/lib/deployment-template'
import {constraintTypeFromRequirement} from 'oc_vue_shared/lib/resource-template'
import {deleteFiles} from 'oc_vue_shared/client_utils/commits'
import { fetchTypeRepositories, fetchCloudmapServices } from  'oc_vue_shared/client_utils/unfurl-server'
import {cloudmapConnections} from 'oc_vue_shared/client_utils/cloudmap-services'
import { localNormalize } from 'oc_vue_shared/lib/normalize'
import {freeze} from 'oc_vue_shared/client_utils/misc'


const DASHBOARD_PROVIDERS_LIMIT = 15 // this is conservative - in local testing up to 18 was OK

// The unfurl export JSON; typed loosely until the payload types exist.
type Json = Record<string, any>

type Named = {name: string} | string | null | undefined
const nameOf = (x: Named) => (x as {name?: string})?.name || (x as string)

// false from a hook cancels the save
type SaveHook = () => boolean | void | Promise<boolean | void>

interface DeployPath {
    name: string
    environment?: string
    pipelines?: Json[]
    [key: string]: unknown
}

interface State {
    projectEnvironments: Json[]
    resourceTypeCategories: Record<string, unknown>
    // per environment name
    resourceTypeDictionaries: Record<string, Record<string, Json>>
    // per environment scope, '*' for all
    variablesByEnvironment: Record<string, Record<string, string>>
    saveEnvironmentHooks: SaveHook[]
    additionalDashboardProviders: unknown[]
    repositoryDeploymentDependencies: string[]
    tempRepositories: Json[]
    // instances of the cloudmap's services, per requirement type (fully qualified)
    cloudmapConnections: Record<string, Json[]>
    defaults: Json | null
    projectPath: string | null
    ready: boolean
    upstreamCommit: string | {id: string} | null
    upstreamProject: number | string | null
    upstreamId: number | null
    upstreamBranch?: string | null
    // never set: see "Known bugs to revisit" in the TypeScript plan
    upstreamProjectPath?: string
    autostop?: number
    deploymentPaths?: DeployPath[]
    incrementalDeploymentEnabled: boolean
}

type Context = ActionContext<State, any>

// what deploying needs to know; the rest goes to prepareVariables
interface DeployParameters {
    deploymentName: string
    environmentName: string
    deployPath: string
    projectUrl?: string
    workflow?: string
    schedule?: string
    skipCommit?: boolean
    deployOptions?: Json
    [key: string]: unknown
}

const state = (): State => ({
    projectEnvironments: [],
    resourceTypeCategories: {},
    resourceTypeDictionaries: {},
    variablesByEnvironment: {},
    saveEnvironmentHooks: [],
    additionalDashboardProviders: [],
    repositoryDeploymentDependencies: [],
    tempRepositories: [],
    cloudmapConnections: {},
    defaults: null,
    projectPath: null,
    ready: false,
    upstreamCommit: null, upstreamProject: null, upstreamId: null,

    // leave always true while until the dispatch script is updated
    incrementalDeploymentEnabled: true,
});



const mutations = {
    setProjectPath(state: State, projectPath: string | null) {
        state.projectPath = projectPath
    },

    addRepositoryDependencies(state: State, dependencies: string[]) {
        state.repositoryDeploymentDependencies = state.repositoryDeploymentDependencies.concat(dependencies)
    },

    clearRepositoryDependencies(state: State) {
        state.repositoryDeploymentDependencies = []
    },

    onSaveEnvironment(state: State, cb: SaveHook) {
        state.saveEnvironmentHooks.push(cb)
        state.saveEnvironmentHooks = state.saveEnvironmentHooks
    },

    clearSaveEnvironmentHooks(state: State) {
        state.saveEnvironmentHooks = []
    },

    setCloudmapConnections(state: State, {type, instances}: {type: string, instances: Json[]}) {
        state.cloudmapConnections = {...state.cloudmapConnections, [type]: instances}
    },

    setDeploymentPaths(state: State, deploymentPaths: DeployPath[]) {
        deploymentPaths.forEach(
            dp => {
                if(Array.isArray(dp.pipelines)) {
                    // dp.pipeline = dp.pipelines[dp.pipelines.length - 1]
                }
            }
        )
        state.deploymentPaths = deploymentPaths
    },

    setUpstreamCommit(state: State, upstreamCommit: State['upstreamCommit']) {
        state.upstreamCommit = upstreamCommit
    },

    setUpstreamId(state: State, upstreamId: number | null) {
        state.upstreamId = upstreamId
    },

    setUpstreamProject(state: State, upstreamProject: {id: number} | number | string | null) {
        state.upstreamProject = (upstreamProject as {id?: number})?.id || upstreamProject as number | string | null
    },

    setUpstreamBranch(state: State, upstreamBranch: string | null) {
        state.upstreamBranch = upstreamBranch
    },


    setAutostop(state: State, autostop: number) {
        state.autostop = autostop
    },

    setIncrementalDeployment(_state: State, _incrementalDeploymentEnabled: boolean) {
        //state.incrementalDeploymentEnabled = incrementalDeploymentEnabled
    },

    clearUpstream(state: State) {
        state.upstreamCommit = null
        state.upstreamProject = null
        state.upstreamBranch = null
        state.upstreamId = null
        //state.incrementalDeploymentEnabled = false
    },

    setReady(state: State, readyStatus: boolean) {
        state.ready = readyStatus
    },

    setProjectEnvironments(state: State, environments: Json[]) {
        state.projectEnvironments = environments
    },

    setResourceTypeDictionary(state: State, { environment, dict }: {environment: Named, dict: Record<string, Json>}) {
        state.resourceTypeDictionaries[nameOf(environment)] = dict
    },

    // Creation writes to the unfurl server and nothing re-reads before the UI
    // shows the new environment, so seed it here. This is a write-shaped record;
    // the next authoritative export replaces the whole list wholesale.
    addProjectEnvironment(state: State, environment: Json) {
        state.projectEnvironments = [
            ...state.projectEnvironments.filter(env => env.name != environment.name),
            environment
        ]
    },

    // TODO maybe add something that will delete the environment, that can also keep the state of the application consistent
    discardEnvironment(state: State, environmentName: string) {
        state.projectEnvironments = state.projectEnvironments.filter(env => env.name != environmentName)
    },

    setVariablesByEnvironment(state: State, variablesByEnvironment: State['variablesByEnvironment']) {
        state.variablesByEnvironment = variablesByEnvironment
    },

    setVariableByEnvironment(state: State, {environmentName, variableName, variableValue}: {environmentName: string, variableName: string, variableValue: string}) {
        const variables = state.variablesByEnvironment[environmentName] || {}
        variables[variableName] = variableValue
        state.variablesByEnvironment[environmentName] = variables
    },

    setAdditionalProviders(state: State, additionalDashboardProviders: unknown[]) {
        state.additionalDashboardProviders = additionalDashboardProviders
    },

    setDefaults(state: State, defaults: Json | null) {
        state.defaults = defaults
    },

    /*
     * tentative change - temp repositories tracked with blueprints
     * remove tempRepositories in environment store when ready
    addTempRepository(state, repo) {
        state.tempRepositories.push(repo)
    },
    */

    setResourceTypeCategories(state: State, categories: Record<string, unknown>) {
        state.resourceTypeCategories = categories
    }
};

/**
 * Save the mutations `prepare` pushes and wait for the commit. A deploy job pushes its results straight to the
 * branch, outside the write queue, so a write based on the commit before that push is refused as stale (409); for
 * writes whose effect doesn't depend on that base -- an environment's removal, a pipeline recorded on a deploy path,
 * neither of which a job's push touches -- resend once on the branch head.
 */
async function saveResendingIfStale({commit, dispatch}: Pick<Context, 'commit' | 'dispatch'>, projectPath: string, prepare: () => void) {
    prepare()
    try {
        await dispatch('commitPreparedMutations', {waitForCommit: true}, {root: true})
    } catch(e) {
        // refused at once (409), or queued and then discarded when the batch couldn't apply on the moved branch
        const err = e as {response?: {status?: number}, discarded?: boolean}
        if(err.response?.status != 409 && !err.discarded) throw e
        const branch = await getOrFetchCurrentBranch(encodeURIComponent(projectPath))
        // the refused or discarded write is no longer pending: left recorded, its queueid would make the head lookup's
        // answer be ignored (unfurlServerGet keeps a queueid a read didn't wait for) and the resend go out on the old base
        const stored = getLastCommit(projectPath, branch!)
        if(stored?.queueid) setLastCommit(projectPath, branch!, {...stored, queueid: 0, discarded: ''})
        await refreshLatestCommit(projectPath, branch!)
        commit('clearPreparedMutations', null, {root: true})
        prepare()
        await dispatch('commitPreparedMutations', {waitForCommit: true}, {root: true})
    }
}

const actions = {

    async runEnvironmentSaveHooks({state}: Context) {
        for(const hook of state.saveEnvironmentHooks) {
            let result = hook()
            if(typeof (result as Promise<unknown>)?.then == 'function') {
                result = await result
            }
            if(result === false) { return false }
        }
        return true
    },

    async environmentTriggerPipeline({rootGetters, state, getters, commit, dispatch}: Context, parameters: DeployParameters): Promise<false | {pipelineData: Json, deployVariables: Json[]} | undefined> {
        if(! await dispatch('runDeploymentHooks', null, {root: true})) {return false}
        const dp = getters.lookupDeployPath(parameters.deploymentName, parameters.environmentName)

        commit('setUpdateType', 'environment', {root: true})
        commit('setUpdateObjectProjectPath', rootGetters.getHomeProjectPath, {root: true})
        await dispatch('runEnvironmentSaveHooks') // putting this before pipeline so the upstream vars can be set

        // if upstreamProject is set as an ID, look up the upstream path
        const upstreamProjectPath = (
            !isNaN(parseInt(state.upstreamProject as string))?
                await fetchProjectInfo(state.upstreamProject!):
                null
        )?.path_with_namespace

        if(upstreamProjectPath) {
            commit('addRepositoryDependencies', [upstreamProjectPath])
        }


        let deploymentDependencies: (string | undefined)[] = []
        let projectPath: string

        if(projectPath = rootGetters.getCurrentProjectPath) {
            deploymentDependencies = state.repositoryDeploymentDependencies
        } else {
            const deploymentDict = rootGetters.getDeploymentDictionary(
                parameters.deploymentName,
                parameters.environmentName
            )

            try {
                // result can contain null values; will filter out later
                projectPath = (Object.values(deploymentDict.DeploymentTemplate)[0] as Json).projectPath
                deploymentDependencies = [
                    projectPath,
                    ...(Object.values(deploymentDict.repositories) as Json[]).map(repo => {
                        try {
                            return (new URL(repo.url)).pathname.slice(1).replace(/\.git$/, '')
                        } catch(e) {}
                    })
                ]

                deploymentDependencies = _.uniq(deploymentDependencies)
            } catch(e) {
                console.error(
                    `Can't get deployment dependencies for ${JSON.stringify(parameters, null, 2)}`,
                    e,
                    'This is probably a GCP OAUTH flow environment'
                )
            }
        }

        const projects = await Promise.all(
            deploymentDependencies.map(
                dep => fetchProjectInfo(encodeURIComponent(dep!))
                    .catch(e => {
                        commit(
                            'createError',
                            {message: `Couldn't lookup dependency info (${e.message})`, context: dep, severity: 'critical'},
                            {root: true}
                        )
                    })
            )
        )

        if(rootGetters.hasCriticalErrors) return

        const dashboardProjectId = (await fetchProjectInfo(encodeURIComponent(rootGetters.getHomeProjectPath)))!.id

        let writableBlueprintProjectUrl: string | undefined, blueprintToken: string | undefined
        const dependencies = deploymentDependencies
            .reduce((acc: Record<string, string>, v, i) => {
                // v left null instead of filtered out so we can zip here
                if(!v) return acc
                // the .catch above leaves void in the element type, which `!` does
                // not remove without strictNullChecks (the component typecheck)
                const project = projects[i] as ProjectInfo
                if(project.visibility == 'public') return acc
                const variableName = toDepTokenEnvKey(project.id!)


                // TODO move this side effect out of a reduce
                if(v == projectPath && parameters.projectUrl) {
                    const url = new URL(parameters.projectUrl)
                    url.username = `UNFURL_DEPLOY_TOKEN_${dashboardProjectId}`
                    url.password = '$' + variableName
                    writableBlueprintProjectUrl = url.toString()
                    blueprintToken = variableName
                }

                if(!getters.lookupVariableByEnvironment(variableName, '*')) {
                    acc[v] = variableName
                }

                return acc
            }, {})

        const deployVariables = await prepareVariables({
            ...parameters,
            writableBlueprintProjectUrl,
            blueprintToken,
            upstreamCommit: (state.upstreamCommit as {id?: string})?.id || state.upstreamCommit as string,
            upstreamBranch: state.upstreamBranch ?? undefined,
            upstreamProject: state.upstreamProject ?? undefined,
            upstreamProjectPath: upstreamProjectPath as string | undefined,
            mockDeploy: rootGetters.UNFURL_MOCK_DEPLOY,
        })


        // The pipeline pins whatever SHA the branch points at when GitLab
        // creates it, so the write this deployment depends on has to be
        // committed first -- awaiting the save is not enough, it returns as
        // soon as the write is queued.
        await awaitQueuedWrite(rootGetters.getHomeProjectPath)

        let data: Json

        try {
            data = await triggerAtomicDeployment(
                rootGetters.getHomeProjectPath,
                {
                    variables: deployVariables,
                    dependencies,
                    schedule: parameters.schedule || 'now',
                    ...parameters.deployOptions
                }
            )
        } catch(e) {
            commit(
                'createError',
                {
                    // the server's reason, e.g. "no UNFURL_PROJECT_TOKEN bot", rather than the bare status
                    message: `Failed to trigger deployment (${(e as {response?: {data?: {message?: string}}}).response?.data?.message || (e as Error).message})`,
                    context: {
                        projectPath: rootGetters.getHomeProjectPath,
                        variables: deployVariables,
                        dependencies,
                        ...parameters.deployOptions
                    },
                    severity: 'critical'
                },
                {root: true}
            )
            return
        }

        const pipelines = [...(dp?.pipelines || [])]

        function dataToPipelineObj(data: Json | undefined, deployVariables: Json[]) {
            return data?
            {
                id: data.id,
                flags: data.flags,
                'commit_id': data.commit?.id || data.commit,
                variables: Object.values(deployVariables).filter(variable => !variable.masked).reduce((acc: Record<string, string>, variable) => {acc[variable.key] = variable.secret_value; return acc}, {}),
                'upstream_commit_id': (state.upstreamCommit as {id?: string})?.id || state.upstreamCommit,
                'upstream_pipeline_id': state.upstreamId,
                'upstream_project_id': (state.upstreamProject as unknown as {id?: number})?.id || state.upstreamProject,
                'upstream_project_path': state.upstreamProjectPath,
                'upstream_branch': state.upstreamBranch
            } :
            null
        }

        const pipeline = dataToPipelineObj(data, deployVariables)
        if(pipeline) {pipelines.push(pipeline)}

        if(state.autostop && parameters.workflow == 'deploy') {
            const {pipelineData, deployVariables}: {pipelineData: Json, deployVariables: Json[]} = (await dispatch(
                'undeployFrom',
                {
                    ...parameters,
                    schedule: `${state.autostop} seconds`,
                    skipCommit: true
                }
            ))

            const autostopPipeline = dataToPipelineObj(pipelineData, deployVariables)
            if(autostopPipeline) {
                pipelines.push(autostopPipeline)
            }
        }

        if(!parameters.skipCommit) {
            const commitMessage = parameters.workflow == 'undeploy'?
                `Undeploy ${parameters.deploymentName} from ${parameters.environmentName}`:
                `Deploy ${parameters.deploymentName} into ${parameters.environmentName}`

            // committed before the caller moves on to the deployment's page: read earlier, its deploy path has no
            // pipeline yet, so the page never looks up the job (until a reload)
            await saveResendingIfStale({commit, dispatch}, state.projectPath || rootGetters.getHomeProjectPath, () => {
                commit('setUpdateType', 'environment', {root: true})
                commit('setUpdateObjectProjectPath', state.projectPath, {root: true})
                commit('setCommitMessage', commitMessage)
                commit('pushPreparedMutation', () => {
                    return [{
                        typename: 'DeploymentPath',
                        patch: {
                            __typename: 'DeploymentPath',
                            environment: parameters.environmentName,
                            'project_id': data?.project?.id,
                            pipelines,
                            'incremental_deploy': state.incrementalDeploymentEnabled ?? false,
                        },
                        target: parameters.deployPath
                    }]
                })
            })
            commit('clearUpstream')
            commit('clearRepositoryDependencies', null)
        }

        return {pipelineData: data, deployVariables}
    },
    deployInto({dispatch}: Context, parameters: DeployParameters) {
        return dispatch('environmentTriggerPipeline', {...parameters, workflow: 'deploy'})
    },
    undeployFrom({dispatch}: Context, parameters: DeployParameters) {
        return dispatch('environmentTriggerPipeline', {...parameters, workflow: 'undeploy'})
    },
    /** Remove an environment from the dashboard's unfurl.yaml and wait for the commit. */
    async deleteEnvironmentRecord({rootGetters, commit, dispatch}: Context, environmentName: string) {
        const projectPath = rootGetters.getHomeProjectPath
        await saveResendingIfStale({commit, dispatch}, projectPath, () => {
            commit('setUpdateObjectProjectPath', projectPath, {root: true})
            commit('setUpdateType', 'delete-environment', {root: true})
            commit('pushPreparedMutation', () => [{typename: 'DeploymentEnvironment', target: environmentName, patch: null}], {root: true})
        })
    },
    async deleteDeployment({state, rootGetters, getters, commit, dispatch}: Context, {deploymentName, environmentName}: {deploymentName: string, environmentName: string}) {
        const deployPath = rootGetters.lookupDeployPath(deploymentName, environmentName)
        commit('useBaseState', {}, {root: true})
        commit('setUpdateType', 'delete-deployment', {root: true})
        commit('setUpdateObjectProjectPath', rootGetters.getHomeProjectPath, {root: true})
        commit('setCommitMessage', `Delete deployment ${deploymentName}`, {root: true})

        const envvarsUpdate: Record<string, {_destroy: boolean}> = {}
        Object.keys(state.variablesByEnvironment[environmentName] ?? {}).forEach(envvar => {
            if(envvar.startsWith(`${deploymentName.replace(/-/g, '_')}__`)) {
                envvarsUpdate[envvar] = {_destroy: true}
            }
        })

        commit('pushPreparedMutation', () => {
            return [{
                typename: 'DeploymentPath',
                patch: null,
                target: deployPath.name
            }]
        })
        const startedAt = new Date(Date.now()).toISOString()
        let result: {method?: string, response?: {deleted_ensembles?: {kept_reason: string}[]}} | undefined
        try {
            // an older server's fallback needs this committed before deleteFiles moves the branch: the queued
            // unfurl.yaml write would otherwise never land, leaving the deployment listed with no ensemble
            result = await dispatch('commitPreparedMutations', {waitForCommit: true}, {root: true})
        } catch(_e) {
            const e = _e as Error & {response?: {status?: number}, discarded?: boolean}
            // still staged, it would be sent again with the next deployment deleted
            commit('resetStagedChanges', null, {root: true})
            // a write refused at once is already reported, and one refused in the queue may be (unfurl-server-events)
            if(!rootGetters.errors?.some((error: {time: string}) => error.time >= startedAt)) {
                const refused = e.discarded || e.response?.status == 409
                commit('createError', {
                    message: refused
                        ? `${deploymentName} was not deleted: ${e.message}. Reload the page before trying again`
                        : `Could not confirm that ${deploymentName} was deleted: ${e.message}. Reload the page to check`,
                    context: e,
                    severity: 'critical'
                }, {root: true})
            }
            throw e
        }

        // only now: if the delete is refused, the deployment still needs them
        await patchEnv(envvarsUpdate, environmentName, rootGetters.getHomeProjectPath)

        const keptReason = result?.response?.deleted_ensembles?.find(deleted => deleted.kept_reason)?.kept_reason
        if(keptReason) {
            commit('createError', {message: `${deploymentName} was deleted, but its files were kept: ${keptReason}`, severity: 'minor'}, {root: true})
        }

        // only a server without /delete_ensemble leaves the files
        if(result?.method != 'delete_deployment') return
        await deleteFiles(
            encodeURIComponent(rootGetters.getHomeProjectPath),
            [deployPath.name + '/ensemble.yaml'],
            {
                commitMessage: `Delete deployment records for ${deploymentName}`,
                accessToken: getters.lookupVariableByEnvironment('UNFURL_PROJECT_TOKEN', '*')
            }
        )
    },

    // The cloudmap's services a requirement could connect to, once per type; a failed
    // fetch commits nothing, so the next requirement of the type asks again.
    async fetchCloudmapConnections({state, commit, rootGetters}: Context, {requirement}: {requirement: Parameters<typeof constraintTypeFromRequirement>[0]}) {
        const type = cloudmapConnectionType(requirement, rootGetters)
        if(!type || state.cloudmapConnections[type]) return
        const response = await fetchCloudmapServices(type)
        if(!response) return
        const instances = cloudmapConnections(response, {requirementType: type, homeProjectPath: rootGetters.getHomeProjectPath})
        const dictionary = state.resourceTypeDictionaries[rootGetters.getCurrentEnvironmentName] || {}
        instances.forEach(instance => localNormalize(instance, 'ResourceTemplate', {ResourceType: dictionary}))
        commit('setCloudmapConnections', {type, instances})
    },

    async fetchProjectEnvironments({commit, rootGetters}: Context, options: {fullPath: string, branch?: string, setCurrentBranch?: boolean, includeDeployments?: boolean, only?: string, staleOk?: boolean}) {
        const {fullPath, branch, setCurrentBranch, includeDeployments, only, staleOk} = {includeDeployments: true, ...options}
        let environments: Json[] = []
        try {
            const result = await fetchEnvironments({
                fullPath,
                branch: branch || await getOrFetchCurrentBranch(encodeURIComponent(fullPath)),
                setCurrentBranch,
                includeDeployments,
                only,
                staleOk,
            })

            result.errors.forEach(e => commit('createError', e, {root: true}))

            if(rootGetters.hasCriticalErrors) return
            // a failed export comes back bare, and has reported itself critical above
            if(!('ResourceType' in result)) return

            environments = result.environments

            Object.values(result.ResourceType).forEach(type => localNormalize(type, 'ResourceType', {ResourceType: result.ResourceType}))
            // TODO figure out if we might need ResourceType dictionary per environment
            for(const environment of environments) {
                Object.values(environment.instances || {}).forEach(instance => localNormalize(instance, 'ResourceTemplate', {ResourceType: result.ResourceType}))
                Object.values(environment.connections || {}).forEach(connection => localNormalize(connection, 'ResourceTemplate', {ResourceType: result.ResourceType}))

                if(environment.primary_provider) {
                    localNormalize(environment.primary_provider, 'ResourceTemplate', {ResourceType: result.ResourceType})
                }

                commit('setResourceTypeDictionary', {environment, dict: result.ResourceType})
            }

            commit('setDefaults', result.defaults)
            commit('setDeploymentPaths', result.deploymentPaths)

            if(includeDeployments) {
                commit('setDeployments', result.deployments)
            }
        }
        catch(e){
            console.error(e)
            if(window.gon.current_username) {
                commit('createError', {
                    message: `Could not fetch project environments (${e})`,
                    context: e,
                    severity: 'critical',
                    issue: 'Missing environment',
                })
            }
            environments = []

        }
        commit('setProjectEnvironments', environments)
    },
    async fetchEnvironmentVariables({commit, rootGetters}: Context, {fullPath}: {fullPath: string}) {
        let envvars: Awaited<ReturnType<typeof fetchEnvironmentVariables>> = []
        try {
            envvars = await fetchEnvironmentVariables(fullPath)
        } catch(e) {
            throw new Error(`Failed to fetch environment variables for ${fullPath}`, {cause: e})
        }

        const variablesByEnvironment: State['variablesByEnvironment'] = {'*': {}}
        for(const variable of envvars) {
            if(!variable.environment_scope) continue
            const varsForEnv = variablesByEnvironment[variable.environment_scope] || {}
            varsForEnv[variable.key] = variable.value!
            variablesByEnvironment[variable.environment_scope] = varsForEnv
        }

        try {
            const namespaceDNS = rootGetters.getCurrentNamespace.split('/').reverse().join('.')?.toLowerCase()
            variablesByEnvironment['*']['PROJECT_DNS_ZONE'] = namespaceDNS + '.u.opencloudservices.net'
            commit('setVariablesByEnvironment', variablesByEnvironment)
        } catch(e) {
            throw new Error('Unable to set PROJECT_DNS_ZONE', {cause: e})
        }
    },
    async generateVaultPasswordIfNeeded({getters, commit, dispatch}: Context, _: {fullPath: string}) {
        if(window.gon.unfurl_gui) return
        const promises: Promise<unknown>[] = []
        if(!getters.lookupVariableByEnvironment('UNFURL_VAULT_DEFAULT_PASSWORD', '*')) {
            const UNFURL_VAULT_DEFAULT_PASSWORD = tryResolveDirective({_generate: {preset: 'password'}})
            promises.push(
                dispatch('setEnvironmentVariable', {environmentName: '*', variableName: 'UNFURL_VAULT_DEFAULT_PASSWORD', variableValue: UNFURL_VAULT_DEFAULT_PASSWORD, masked: true})
                .catch((e: Error) => commit(
                        'createError',
                        {
                            message: `Could not set vault password: ${e.message}`,
                        }
                    ))
            )
        }

        // issues with reactivity if this isn't set
        if(!getters.lookupVariableByEnvironment('UNFURL_PROJECT_SUBSCRIPTIONS', '*')) {
            promises.push(
                dispatch('setEnvironmentVariable', {environmentName: '*', variableName: 'UNFURL_PROJECT_SUBSCRIPTIONS', variableValue: "{}", masked: false})
            )
        }

        await Promise.all(promises)
    },
    async createAccessTokenIfNeeded({getters, dispatch}: Context, {fullPath}: {fullPath: string}) {
        // #!if !standalone
        const projectInfo = await fetchProjectInfo(encodeURIComponent(fullPath))
        const namespace = projectInfo?.namespace

        if(!namespace) return

        try {
            if(!getters.lookupVariableByEnvironment('UNFURL_PROJECT_TOKEN', '*')) {
                const scopes = ['api', 'read_api', 'read_registry', 'write_registry', 'read_repository', 'write_repository']
                const UNFURL_PROJECT_TOKEN = await generateProjectAccessToken(encodeURIComponent(fullPath), {name: 'UNFURL_PROJECT_TOKEN', scopes})

                if(! UNFURL_PROJECT_TOKEN) return
                await dispatch('setEnvironmentVariable', {environmentName: '*', variableName: 'UNFURL_PROJECT_TOKEN', variableValue: UNFURL_PROJECT_TOKEN, masked: true})
            }
        } catch(e) {
            console.warn('Unable to create access token')
        }
        // #!endif
    },

    async ocFetchEnvironments({ commit, dispatch, rootGetters }: Context, options: {fullPath?: string, projectPath?: string, branch?: string, setCurrentBranch?: boolean, includeDeployments?: boolean, only?: string, staleOk?: boolean}) {
        const {fullPath, projectPath, branch, setCurrentBranch, includeDeployments, only, staleOk} = {
            includeDeployments: true,
            ...options
        }

        const _projectPath = fullPath || projectPath || rootGetters.getHomeProjectPath
        commit('setProjectPath', _projectPath)
        await Promise.all([
            (async () => {
                try {
                    await dispatch('fetchEnvironmentVariables', {fullPath: _projectPath})
                    await Promise.all([
                        // vault password must NOT be generated if we failed to fetch enviornment variables
                        dispatch('generateVaultPasswordIfNeeded', {fullPath: _projectPath}),
                        dispatch('createAccessTokenIfNeeded', {fullPath: _projectPath})
                    ])
                } catch(e) {
                    console.warn('@ocFetchProjectEnvironments: Could not read/write envvars', e)
                }
            })(),
            dispatch('fetchProjectEnvironments', {fullPath: _projectPath, branch, setCurrentBranch, includeDeployments, only, staleOk})
        ])

        commit('setReady', true)
    },

    async environmentFromProvider({state, commit, dispatch}: Context, {provider, newEnvironmentName}: {provider: {source: string, template: Json, environment: Json}, newEnvironmentName: string}) {
        /* If the provider is a connection, we'll copy all of the instances and the environment variables associated with:
         *   (1) the connection (2) each instance.
         *
         * If the provider is an instance, we'll copy only the instance and assume there are no dependencies.
         * In this case we'll copy only environment variables associated with the instance itself.
        */
        const cloneTarget = slugify(newEnvironmentName)
        const variables: string[] = []
        let instances: Json[] | Record<string, Json> = []
        const primary_provider = cloneDeep(provider.template)
        environmentVariableDependencies(primary_provider).forEach(v => variables.push(v))
        if(provider.source == 'connection') {
            instances = cloneDeep(provider.environment.instances) as Record<string, Json>
            // keyed by name, not a list
            for(const instance of Object.values(instances)) {
                environmentVariableDependencies(instance).forEach(v => variables.push(v))
            }
        }
        await shareEnvironmentVariables(state.projectPath!, provider.environment.name, cloneTarget, variables, '')

        commit('setUpdateType', 'environment', {root: true})
        commit('setUpdateObjectProjectPath', state.projectPath, {root: true})
        commit('pushPreparedMutation', () => {
            return [{
                typename: 'DeploymentEnvironment',
                patch: {
                    __typename: 'DeploymentEnvironment',
                    instances,
                    connections: {
                        primary_provider
                    }
                },
                target: cloneTarget
            }]
        })
        await dispatch('commitPreparedMutations', {}, {root: true})
    },

    async setEnvironmentVariable({commit, rootGetters}: Context, {environmentName, variableName, variableValue, masked}: {environmentName: string, variableName: string, variableValue: string, masked?: boolean}) {
        commit('setVariableByEnvironment', {environmentName, variableName, variableValue})
        await patchEnv({[variableName]: {value: variableValue, masked: !!masked}}, environmentName, rootGetters.getHomeProjectPath)
    },

    async loadAdditionalProviders({rootGetters, commit}: Context, {accessLevel=30}: {accessLevel?: number}) {
        // include developer access for deploy requests, etc.
        const dashboardsOfLevel: {path_with_namespace: string}[] | undefined = (await axios.get(`/api/v4/dashboards?min_access_level=${accessLevel}`))?.data
            ?.filter((dashboard: {path_with_namespace: string}) => dashboard.path_with_namespace != rootGetters.getHomeProjectPath)


        if(dashboardsOfLevel && dashboardsOfLevel.length > DASHBOARD_PROVIDERS_LIMIT) {
            commit('createError', {
                message: `Load cloud providers: cannot list providers for all dashboards with access - too many dashboard memberships`,
                context: {
                    skippedDashboards: dashboardsOfLevel.slice(DASHBOARD_PROVIDERS_LIMIT),
                },
                severity: 'major'
            }, {root: true})
        }

        // limited to DASHBOARD_PROVIDERS_LIMIT for query complexity
        const dashboards = dashboardsOfLevel?.slice(0, DASHBOARD_PROVIDERS_LIMIT)?.map(dashboard => fetchDashboardProviders(dashboard.path_with_namespace)) || []

        let dashboardProviders = (await Promise.all(dashboards).catch((e: Error) => {
            commit('createError', {
                message: `Load cloud providers: ${e.message}`,
                context: {
                    dashboards,
                },
                severity: 'major'
            }, {root: true})
        })) || []

        dashboardProviders = dashboardProviders.filter(provider => !!provider)

        commit('setAdditionalProviders', dashboardProviders)
    },

    // optional deployment name
    async environmentFetchTypesWithParams({getters, commit, state}: Context, {environmentName, deploymentName, params, options}: {
        environmentName: string
        deploymentName?: string
        params: Parameters<typeof fetchTypeRepositories>[1]
        options?: {fallbackTypeRepository?: Json}
    }) {
        let currentEnvironmentRepositories = getters.currentEnvironmentRepositories(
            environmentName,
            deploymentName
        )

        let types: Record<string, Json> = {}

        try {
            if(options?.fallbackTypeRepository && currentEnvironmentRepositories.length == 0) {
                currentEnvironmentRepositories = [options.fallbackTypeRepository]
            }
            const result = await fetchTypeRepositories(
                currentEnvironmentRepositories,
                params
            )
            types = result.types as Record<string, Json>

            commit('setResourceTypeCategories', {...state.resourceTypeCategories, ...result.categories})

        } catch(e) {
            console.error(e)
            const context = {
                currentEnvironmentRepositories,
                params,
            }

            try { Object.assign(context, e) }
            catch(e) {console.error(e)}

            commit('createError', {
                message: `Load environment types: failed to fetch types (${(e as Error).message})`,
                context,
                severity: 'major'
            }, {root: true})

            return
        }

        // A copy: these types are store state, and setting an icon on one
        // directly trips Vuex strict mode on Unfurl Cloud, once per known type.
        const currentTypes = {...state.resourceTypeDictionaries[environmentName]}

        Object.entries(types).forEach(([name, type]) => {
            try {
                if(!type._sourceinfo) {
                    throw new Error(`${name} has no sourceinfo`)
                }

                if(currentTypes[name]) {
                    // the current type keeps it too: an incomplete fetched type
                    // is dropped below in its favour
                    const icon = type.icon || currentTypes[name].icon
                    currentTypes[name] = {...currentTypes[name], icon}
                    type.icon = icon
                }

                if(currentTypes[name] && type._sourceinfo.incomplete) {
                    delete types[name]
                }
            } catch(e) {
                if(!name.startsWith('__primary@')) { // reduntant error?
                    // console.warn(`Can't read repository url from source info: ${e.message}`)
                    // this is quite noisy
                }
            }
        })

        Object.values(types).forEach(type => localNormalize(type, 'ResourceType', {ResourceType: state.resourceTypeDictionaries[environmentName]}))

        commit(
            'setResourceTypeDictionary',
            // prioritize types that are already defined
            {environment: environmentName, dict: {...currentTypes, ...types}}
        )
    }

};
function envFilter(name: string){
    return (env: Json | null | undefined) => env?.name == name
}

// what the getters below read from each other
type EnvironmentGetters = Record<string, any>

type Resolver = (typeName: string) => Json | null

// the cloudmap matches type names exactly, and a requirement's may be unqualified
function cloudmapConnectionType(requirement: Parameters<typeof constraintTypeFromRequirement>[0], rootGetters: any): string | undefined {
    const constraintType = constraintTypeFromRequirement(requirement)
    return constraintType && (rootGetters.resolveResourceTypeFromAny(constraintType)?.name || constraintType)
}

const getters = {
    getEnvironments: (state: State) => state.projectEnvironments,
    getCloudmapConnections: (state: State, _: EnvironmentGetters, _a: unknown, rootGetters: any) => function(requirement: Parameters<typeof constraintTypeFromRequirement>[0]): Json[] {
        const type = cloudmapConnectionType(requirement, rootGetters)
        return cloneDeep((type && state.cloudmapConnections[type]) || [])
    },
    lookupEnvironment: (state: State, getters: EnvironmentGetters) => function(name: string): Json | undefined {return [...getters.getEnvironments, state.defaults].find(envFilter(name))},
    getValidEnvironmentConnections: (state: State, getters: EnvironmentGetters, _: unknown, rootGetters: any) => function(environmentName: string, requirement: Parameters<typeof constraintTypeFromRequirement>[0], _resolver?: Resolver) {
        const resolver: Resolver = _resolver? _resolver: getters.environmentResolveResourceType.bind(getters, environmentName)
        const filter = envFilter(environmentName)
        const environment = state.projectEnvironments.find(filter)
        const constraintType = constraintTypeFromRequirement(requirement)
        const availableTypes = rootGetters.availableResourceTypesForRequirement(requirement, true) // types that would be available to create
        if(!environment) return []
        let result: Json[] = []
        if(environment.instances) result = (Object.values(environment.instances) as Json[]).filter(conn => {
            const connExtends = [
                ...(resolver(conn.type)?.extends || []),
                ...(conn.metadata?.extends || []),
                // allow types declaring deprecates to substitute for any type they deprecate
                ...(resolver(conn.type)?.metadata?.deprecates || [])
                    .map((deprecated: string) => resolver(deprecated)?.extends || [])
                    .flat()
            ]

            return (
                // is our create type in extends or would a deprecating type be valid to connect
                connExtends?.includes(constraintType) ||
                availableTypes.some((type: Json) => type.metadata.deprecates?.includes(conn.type))
            )
        })

        /*
         * primaries by default
        rootGetters.filteredPrimariesByEnvironment(environmentName, (primary, {type}) => type?.extends?.includes(constraintType))
            .forEach(primary => {
                const name = `__${primary._deployment}`
                const title = rootGetters.lookupDeployment(primary._deployment, environmentName)?.title || name
                result.push({...primary, name, title})
            })
        */

        return result
    },

    // TODO merge these implementations
    getMatchingEnvironments: (_: State, getters: EnvironmentGetters) => function(type?: string | null): Json[] {
        // uncomment to make local dev agnostic
        //if(!type) { return getters.getEnvironments }
        const result = getters.getEnvironments.filter((env: Json) => {
            const connections: Json[] = Array.isArray(env.connections)? env.connections: Object.values(env.connections)

            if(connections.length == 0 && !type) {
                return true
            }

            for(const connection of connections) {
                if(lookupCloudProviderAlias(connection?.type) == lookupCloudProviderAlias(type)) { return true }
            }

            return false
        })
        return result
    },

    getDefaultEnvironmentName: (_: State, getters: EnvironmentGetters) => function(type?: string | null) {
        if(!type) return null
        return getters.getMatchingEnvironments(type).find((env: Json) => env.primary_provider && lookupCloudProviderAlias(env.primary_provider.type) == lookupCloudProviderAlias(type))?.name
    },

    lookupConnection: (_: State, getters: EnvironmentGetters) => function(environmentName: string, connectedResource: string) {
        const environment = getters.lookupEnvironment(environmentName)
        try {
            return cloneDeep(environment!.instances[connectedResource])
        } catch(e) {
            return null
        }
    },
    environmentResourceTypeDict(state: State) {
        return function(environment: Named) {
            const environmentName = typeof environment == 'string'? environment: environment?.name
            return state.resourceTypeDictionaries[environmentName!]
        }
    },
    environmentResolveResourceType(state: State) {
        return function(environment: Named, typename: Named): Json | null {
            const environmentName = typeof environment == 'string'? environment: environment?.name
            const dict = state.resourceTypeDictionaries[environmentName!]
            let result
            if (dict) result = freeze(dict[nameOf(typename)])

            if(dict && !result) {
                const qualifiedPrefix = `${nameOf(typename)}@`
                for(const key in dict) {
                    if(key.startsWith(qualifiedPrefix)) {
                        result = dict[key]
                    }
                }
            }

            return result || null
        }
    },
    environmentLookupDiscoverable(state: State, getters: EnvironmentGetters) {
        return function(_environment: Named) {
            const environmentName = typeof _environment == 'string'? _environment: _environment?.name
            const dict = state.resourceTypeDictionaries[environmentName!]
            if(typeof dict == 'object') {
                const environment = getters.lookupEnvironment(environmentName)
                const resolver = getters.environmentResolveResourceType.bind(null, environment)
                return Object.values(dict).filter(resourceType => isDiscoverable(resourceType as Parameters<typeof isDiscoverable>[0], environment, resolver))
            }
            return null
        }
    },
    environmentHasActiveDeployments(state: State, getters: EnvironmentGetters, _: unknown, rootGetters: any) {
        return function(_environment: Named) {
            const environmentName = typeof _environment == 'string'? _environment: _environment?.name
            const deployments = rootGetters.getDeploymentsByEnvironment(environmentName)
            return deployments.length > 0
        }
    },
    // TODO rename to lookupDeployPathByEnvironment?
    lookupDeployPath(state: State) {
        return function(deploymentName: string, environmentName: string): DeployPath | undefined {
            const re = (new RegExp(`(/|^)${deploymentName}$`))

            const matchingSuffix = (state.deploymentPaths ?? []).filter(dp => re.test(dp.name))
            const prefix = `environments/${environmentName}`

            return matchingSuffix.find(dp => dp.name?.startsWith(prefix)) || matchingSuffix[0]
        }
    },
    // do not use if the pipeline may have not been started yet
    lookupLastRecordedPipeline(state: State, getters: EnvironmentGetters) {
        return function(deploymentName: string, environmentName: string) {
            const deployPath = getters.lookupDeployPath(deploymentName, environmentName)
            return _.last(deployPath?.pipelines)
        }
    },
    hasDeployPathKey(state: State) {
        return function(key: string) {
            return (state.deploymentPaths ?? []).some(dp => dp.name == key)
        }
    },
    lookupVariableByEnvironment(state: State) {
        return function(variable: string, environmentName: Named): string | null {
            const name = nameOf(environmentName)
            try {
                return state.variablesByEnvironment[name][variable]
            } catch(e) {}
            return null
        }
    },
    lookupProjectToken(state: State, getters: EnvironmentGetters) {
        return function(projectId: string | number) {
            const key = toDepTokenEnvKey(projectId)
            return getters.lookupVariableByEnvironment(key, '*')
        }
    },
    environmentsAreReady(state: State) {
        return state.ready
    },
    availableProviders(_: State, getters: EnvironmentGetters) {
        const result: {environment: Json, template: Json, source: 'connection' | 'instance'}[] = []
        function isValidProvider(environment: Json, template: Json) {
            const type = getters.environmentResolveResourceType(environment, template.type)
            if(!Array.isArray(type?.extends)) return false
            return type.extends.includes('unfurl.relationships.ConnectsTo.CloudAccount') || type.extends.includes('unfurl.relationships.ConnectsTo.K8sCluster')
        }
        for(const environment of getters.getEnvironments) {
            for(const connection of Object.values(environment.connections) as Json[]) {
                if(isValidProvider(environment, connection)) {
                    result.push({environment, template: connection, source: 'connection'})
                }
            }
            for(const instance of Object.values(environment.instances) as Json[]) {
                if(isValidProvider(environment, instance)) {
                    result.push({environment, template: instance, source: 'instance'})
                }
            }
        }
        return result
    },
    userCanEdit(_: State, getters: EnvironmentGetters) {
        // we can't read or set UNFURL_VAULT_DEFAULT_PASSWORD if we're not a maintainer
        // NOTE this criteria is meaningless when we're editing a blueprint
        return window.gon.unfurl_gui || !!getters.lookupVariableByEnvironment('UNFURL_VAULT_DEFAULT_PASSWORD', '*')
    },

    getEnvironmentDefaults(state: State) { return state.defaults || null },

    getVariables(state: State) {
        return function(environment: Named) {
            const environmentName = nameOf(environment)

            return {...state.variablesByEnvironment['*'], ...state.variablesByEnvironment[environmentName]}
        }
    },

    environmentTypeRepositories(state: State, getters: EnvironmentGetters) {
        return function(environment: Named): Json[] {
            const environmentName = nameOf(environment)
            {
                const environment = getters.lookupEnvironment(environmentName)

                if(!environment) {
                    throw new Error(`Environment not found ${environmentName}`)
                }

                // A freshly created environment is seeded from the write
                // payload, which carries no repositories -- the export that
                // would supply them is deliberately not awaited during
                // creation. Falling back to the defaults environment's, where
                // they are declared anyway, keeps a type lookup from resolving
                // to null in the window before that export lands.
                const repositories = Object.keys(environment.repositories || {}).length
                    ? environment.repositories
                    : (state.defaults?.repositories || {})

                // call types on unique repositories
                return Object.values(repositories)
            }
        }
    },

    providerTypesForEnvironment(state: State, getters: EnvironmentGetters) {
        return function(environment: Named) {
            const environmentName = nameOf(environment)
            {
                const environment = getters.lookupEnvironment(environmentName)
                return _.uniq((Object.values(environment.connections) as Json[]).map(conn => conn.type))
            }
        }
    },

    additionalDashboardProviders(state: State) { return state.additionalDashboardProviders },

    currentEnvironmentRepositories(state: State, getters: EnvironmentGetters, _: unknown, rootGetters: any) {
        return function(environmentName: string, deploymentName?: string): Json[] {
            let repos = getters.environmentTypeRepositories(environmentName)
            if(deploymentName) {
                const deployPath = getters.lookupDeployPath(deploymentName, environmentName)
                repos = [{
                    url: `${window.location.origin}/${rootGetters.getHomeProjectPath}.git`,
                    file: `${deployPath.name}/ensemble.yaml`
                }]
            }
            return [
                ...repos,
                ...state.tempRepositories
            ]

        }
    },

    allDeploymentPaths(state: State) {
        return freeze(state.deploymentPaths)
    },

    getTypeCategory(state: State) {
        return function(category: string) {
            return state.resourceTypeCategories[category]
        }
    }
};

export default {
    state,
    mutations,
    actions,
    getters
} satisfies Module<State, any>;
