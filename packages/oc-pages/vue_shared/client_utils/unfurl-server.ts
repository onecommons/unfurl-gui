import axios from '~/lib/utils/axios_utils'
import { fetchUserAccessToken } from './user';
import { fetchProjectInfo, getLastCommit, setLastCommit, discardQueuedWrite, getOwedWrite, setOwedWrite, clearOwedWrite, getProjectCurrentBranch, setProjectCurrentBranch, getProjectDefaultBranch, setProjectDefaultBranch, createBranch } from "./projects";
import { ensureWatching, beginWrite, endWrite } from './unfurl-server-events';
import { XhrIFrame } from './crossorigin-xhr';
import {DEFAULT_UNFURL_SERVER_URL, shouldEncodePasswordsInExportUrl, unfurlServerUrlOverride, alwaysSendLatestCommit, cloudmapSource, lookupKey, setLocalStorageKey} from '../storage-keys';
import _ from 'lodash'
import {cloudmapTypes, IMPLEMENTATION_REQUIREMENTS_LABEL, TOSCA_METADATA_EXTENSION, TYPE_LIBRARY, typePackage} from './cloudmap-types';
import type {CloudmapLibrariesResponse, CloudmapResponse, CloudmapResourceType} from './cloudmap-types';
import type {CloudmapServicesResponse} from './cloudmap-services';
import type {XhrResponse} from './crossorigin-xhr';
import type {LastCommitResult} from './projects';

// The proxy's error body, relayed by axios or the cross-origin iframe.
type ServerError = Error & {
    response?: {
        status?: number
        data?: {code?: string, message?: string}
        headers?: Record<string, string>
    }
}

// What /export and /types return. Only the fields read here are named; the
// rest is the unfurl export JSON, typed with the Phase 1 payload types.
export interface ExportResponse {
    branch?: string
    default_branch?: string
    latest_commit?: string
    [key: string]: any
}

// A repository entry from a blueprint's `repositories`.
export interface Repository {
    url: string
    file?: string
    temp?: boolean
}

export interface ExportParams {
    projectPath: string
    branch?: string
    file?: string
    sendCredentials?: boolean
}


type Credentials = {sendCredentials?: boolean, username?: string, password?: string | null}

let pageAccessedByReload = false
try {
    pageAccessedByReload= (
        (window.performance.navigation && window.performance.navigation.type === 1) ||
            window.performance
                .getEntriesByType('navigation')
                .map((nav) => (nav as PerformanceNavigationTiming).type)
                .includes('reload')
    )
} catch(e) {}

let transientOverride: string | undefined

export function setTransientUnfurlServerOverride(override: string | undefined) {
    transientOverride = override
}

export function getTransientUnfurlServerOverride() {
    return transientOverride
}

function getOverride(projectPath: string) {
    return transientOverride || unfurlServerUrlOverride(projectPath)
}

function createHeaders({sendCredentials, username, password}: Credentials) {
    const headers: Record<string, string> = {}
    const _sendCredentials = sendCredentials ?? true

    if(pageAccessedByReload) {
        headers['cache-control'] = 'no-cache'
    }

    if(_sendCredentials && username && password) {
        headers['x-git-credentials'] = btoa(username + ':' + password)
    }

    return headers
}

let ufsvIFrame: XhrIFrame | undefined

async function doXhr(projectPath: string, _method: string, url: string, body?: unknown, headers?: Record<string, string>): Promise<XhrResponse | undefined> {
    const method = _method.toUpperCase()
    if(!['GET', 'POST'].includes(method)) throw new Error(`@doXhr: unexpected method for unfurl server "${method}"`)
    if(!getOverride(projectPath)) {
        let response
        if(method == 'GET') { response = await axios.get(url, {headers}) }
        else if(method == 'POST') { response = await axios.post(url, body, {headers}) }
        return response
    } else {
        if(!ufsvIFrame) { ufsvIFrame = new XhrIFrame({rejectErrorCode: true}) }

        // blocking forever in cypress
        await ufsvIFrame.ready

        return await ufsvIFrame.doXhr(_method, url, body, headers)
    }

}

let healthCheckPromise: Promise<void> | undefined

export function healthCheckIfNeeded(projectPath: string) {
    const url = unfurlServerUrlOverride(projectPath)
    if(!url) return

    const key = `ufsv_dev:${url}:${window.gon.current_username}:${projectPath}`
    if(lookupKey(key)) return

    if(!healthCheckPromise) {
        healthCheckPromise = (async () => {
            await doXhr(projectPath, 'GET', `${url}/health?start_development_session=${key}`)
            setLocalStorageKey(key, 'unused')
        })()
    }

    return healthCheckPromise
}

async function healthCheckErrorHelper(projectPath: string) {
    try {
        await healthCheckIfNeeded(projectPath)
    } catch(e) {
        throw new Error('Unable to reach Unfurl Server')
    }

}

const VISIBILITY_KEY = 'unfurl-gui:project-visibility'
const VISIBILITY_TTL_MS = 24 * 60 * 60 * 1000

function storedVisibilities(): Record<string, {visibility: string, at: number}> {
    try { return JSON.parse(localStorage[VISIBILITY_KEY] || '{}') }
    catch { return {} }
}

export function forgetProjectVisibility(projectPath: string) {
    const {[projectPath]: _forgotten, ...rest} = storedVisibilities()
    try { localStorage[VISIBILITY_KEY] = JSON.stringify(rest) } catch { /* nothing remembered either */ }
}

// Remembered across page loads: the lookup held up every /types request on
// every load, and a project's visibility rarely changes. A stale "private"
// only sends credentials it need not; a stale "public" is retried with them
// (unfurlServerGetTypes).
export async function projectVisibility(projectPath: string): Promise<string | undefined> {
    const known = storedVisibilities()[projectPath]
    if(known && Date.now() - known.at < VISIBILITY_TTL_MS) return known.visibility
    // The lookup only decides whether to skip credentials. A project the
    // instance doesn't host (a dashboard importing types from elsewhere)
    // 404s here, and letting that reject would abort the fetch it was only
    // trying to optimise -- fall back to sending credentials instead.
    const visibility = await fetchProjectInfo(encodeURIComponent(projectPath))
        .then(pinfo => pinfo?.visibility)
        .catch(() => undefined)
    if(visibility) {
        try {
            localStorage[VISIBILITY_KEY] = JSON.stringify({...storedVisibilities(), [projectPath]: {visibility, at: Date.now()}})
        } catch { /* storage full or blocked: look it up again next time */ }
    }
    return visibility
}

// Resolve credentials + run the unfurl-server health check. Shared so the
// mechanics are in one place. The defaulting rule for `sendCredentials` is
// caller-controlled via `defaultSendCredentials`:
//   - `true`            → unconditionally send (unfurlServerExport's rule).
//   - `'public-aware'`  → look up project visibility and skip credentials for
//                         public projects (unfurlServerGetTypes's rule).
// In gui mode `fetchUserAccessToken` short-circuits to '' and the visibility
// lookup is skipped — no GitLab round-trips either way.
async function unfurlServerAuth({projectPath, sendCredentials, defaultSendCredentials = true}: {
    projectPath: string
    sendCredentials?: boolean
    defaultSendCredentials?: true | 'public-aware'
}): Promise<Credentials> {
    const shouldFetchProjectInfo =
        // no project, nothing to look up: '' fetched /api/v4/projects/, the
        // list of every project, which held up the types it was fetched for
        !!projectPath &&
        (sendCredentials ?? null) == null &&
        defaultSendCredentials === 'public-aware' &&
        !window.gon.unfurl_gui
    const fetchProjectInfoPromise = shouldFetchProjectInfo ? projectVisibility(projectPath) : null
    const [password, visibility] = await Promise.all([
        // only sent with credentials, so not worth a fetch without them
        sendCredentials === false ? undefined : fetchUserAccessToken(),
        fetchProjectInfoPromise,
    ])
    await healthCheckErrorHelper(projectPath)
    const resolved = sendCredentials
        ?? (defaultSendCredentials === 'public-aware' ? visibility !== 'public' : true)
    return {
        sendCredentials: resolved,
        username: window.gon.current_username,
        password,
    }
}

/*
 * Which commit a read names. 'stored' is the commit an earlier read of this
 * project and branch reported (the writeback at the end of unfurlServerGet);
 * a tuple is one the caller resolved itself; 'none' asks for the branch's head.
 * Naming a commit lets the server answer from its cache, and makes the response
 * cacheable for a day (serve.py's Cache-Control for a URL that names one).
 */
export type ReadPin = 'stored' | 'none' | LastCommitResult

/**
 * The `latest_commit` and `queueid` parameters a read sends, and the queueid it
 * waits for (0 when it sends none).
 */
export function pinParams(projectPath: string, branch: string | undefined, pin: ReadPin, sendQueueid: boolean): {params: string[], sentQueueid: number} {
    let pinned: LastCommitResult | undefined
    if(Array.isArray(pin)) {
        pinned = pin
    } else if(pin == 'stored' && branch) {
        const cached = getLastCommit(projectPath, branch)
        if(cached) pinned = [cached.commit, branch, cached.queueid] as LastCommitResult
    }
    const [latestCommit, pinnedBranch, pinnedQueueid] = pinned || [] as unknown as Partial<LastCommitResult>
    const params: string[] = []
    // not when a developer points the page at their own server for this project:
    // its working copy is what they want to see, whatever this tab saw last
    if(alwaysSendLatestCommit() || !unfurlServerUrlOverride(projectPath)) {
        if(latestCommit && branch && branch == pinnedBranch) {
            params.push(`latest_commit=${latestCommit}`)
        }
    }
    const sentQueueid = sendQueueid ? Number(pinnedQueueid) || 0 : 0
    if(sendQueueid) params.push(`queueid=${sentQueueid}`)
    return {params, sentQueueid}
}

// Build the URL with `auth_project` + optional branch + credentials + the
// pinned commit, issue the GET, and seed sessionStorage with the
// server-reported latest_commit so the next read can name it.
async function unfurlServerGet({
    projectPath, endpoint, branch,
    query = [],
    sendCredentials, username, password,
    // false only when the request's branch was pinned by an explicit
    // branch=<name> url parameter on the page route (?branch=, ?bprev=) —
    // those must not overwrite the project's current_branch
    setCurrentBranch = true,
    pin = 'none',
    // the proxy holds an /export until the write with this queueid has landed
    sendQueueid = false,
}: {
    projectPath: string
    endpoint: string
    branch?: string
    query?: (string | undefined | null)[]
    setCurrentBranch?: boolean
    pin?: ReadPin
    sendQueueid?: boolean
} & Credentials): Promise<ExportResponse | undefined> {
    const baseUrl = getOverride(projectPath) || DEFAULT_UNFURL_SERVER_URL
    const includePasswordInQuery = shouldEncodePasswordsInExportUrl()

    const params: string[] = []
    if(sendCredentials && includePasswordInQuery && username && password) {
        params.push(`username=${username}`)
        params.push(`private_token=${password}`)
    }
    if(branch) params.push(`branch=${branch}`)
    // only a /cloudmap read of the server's own cloudmap names no project
    if(projectPath) params.push(`auth_project=${encodeURIComponent(projectPath)}`)

    const {params: pinned, sentQueueid} = pinParams(projectPath, branch, pin, sendQueueid)
    params.push(...pinned)
    for(const p of query) {
        if(p === undefined || p === null || p === '') continue
        params.push(p)
    }

    const url = `${baseUrl}${endpoint}?${params.join('&')}`.replace(/^\/+/, '/')
    const headers = createHeaders({
        sendCredentials: (!includePasswordInQuery && sendCredentials),
        username, password,
    })

    let data: ExportResponse | undefined
    try {
        data = (await doXhr(projectPath, 'GET', url, null, headers))?.data
    } catch(_e) {
        const e = _e as ServerError
        /*
         * The write this read was waiting on was discarded, so the queueid we
         * sent names a revision that will never exist and polling for it can
         * only time out. Drop the queueid -- not the commit, which the backend
         * rolled the batch back to and is still current -- so the next read
         * takes the ordinary path, and rethrow: a read that silently succeeded
         * here would put the pre-write state on screen as though nothing had
         * been lost, which is the failure this whole path exists to remove.
         */
        if(e.response?.status == 409 && e.response?.data?.code == 'WRITE_DISCARDED') {
            discardQueuedWrite(projectPath, branch, e.response.data.message)
        }
        // as in unfurlServerUpdate: axios only sets e.message to "Request failed
        // with status code N", and callers interpolate it into what the user reads
        const serverMessage = e.response?.data?.message
        if(serverMessage) e.message = serverMessage
        throw e
    }

    const projectId = encodeURIComponent(projectPath)
    const responseBranch = data?.branch
    if (responseBranch && setCurrentBranch) {
        setProjectCurrentBranch(projectId, responseBranch)
    }
    // response may opportunistically report the project's default branch. Unlike
    // current_branch this is a fact about the project, not about this request,
    // so no gating — record it whenever it changed.
    const responseDefaultBranch = data?.default_branch
    if (responseDefaultBranch && responseDefaultBranch !== getProjectDefaultBranch(projectId)) {
        setProjectDefaultBranch(projectId, responseDefaultBranch)
    }
    // key the latest_commit writeback by the branch the server says it ran
    // against — authoritative
    if (data?.latest_commit && responseBranch) {
        // A read that didn't wait for this tab's queued write answers from before it: recording that answer would
        // drop the queueid, and the next read would ask for the old commit with nothing for the server to wait on
        const stored = getLastCommit(projectPath, responseBranch)
        if (!(stored?.queueid && sentQueueid < stored.queueid)) {
            setLastCommit(projectPath, responseBranch, {commit: data.latest_commit})
        }
    }
    return data
}

export async function unfurlServerExport({format, branch, projectPath, includeDeployments, sendCredentials, deploymentPath, environment, lastCommitResult: providedLastCommit, setCurrentBranch = true, unpinned = false}: {
    format: string
    projectPath: string
    branch?: string
    includeDeployments?: boolean
    sendCredentials?: boolean
    deploymentPath?: string
    environment?: string
    lastCommitResult?: LastCommitResult | Promise<LastCommitResult | undefined>
    setCurrentBranch?: boolean
    /** ask for the branch's head, not the commit this page last saw: without it the answer is that commit */
    unpinned?: boolean
}) {
    const resolvedFromCache = !branch
    if (!branch) {
    // If the caller didn't pin a branch, use the branch a previous export
    // response reported using (recorded by unfurlServerGet).
      branch = getProjectCurrentBranch(encodeURIComponent(projectPath))
    }
    // The caller's tuple (which may be a promise), else the commit this tab
    // last saw. We never call fetchLastCommit on our own: callers that need a
    // guaranteed-fresh value resolve it themselves and pass it in.
    const [auth, resolvedFromCaller] = await Promise.all([
        unfurlServerAuth({projectPath, sendCredentials}),
        providedLastCommit,
    ])
    const pin: ReadPin = resolvedFromCaller || (unpinned ? 'none' : 'stored')

    const query = [`format=${format}`]

    if(includeDeployments) {
        query.push('include_all_deployments=1')
    } else if(environment) {
        query.push(`environment=${environment}`)
    }

    if(format == 'deployment' && !deploymentPath) {
        throw new Error('Deployment path is required when exporting a deployment')
    }
    if(deploymentPath) {
        query.push(`deployment_path=${deploymentPath}`)
    }

    try {
        return await unfurlServerGet({
            projectPath, endpoint: '/export', branch,
            query, ...auth,
            setCurrentBranch, pin, sendQueueid: true,
        })
    } catch(e) {
        // don't let a stale cached current_branch pin every subsequent
        // branchless export to a failing request
        if (resolvedFromCache && branch) {
            setProjectCurrentBranch(encodeURIComponent(projectPath), undefined)
        }
        throw e
    }
}

/*
 * A read that may need no credentials: none for a project last seen public, the
 * user's otherwise. A remembered "public" can be stale (a project made private
 * since is unreadable without credentials), so a failed anonymous read is asked
 * again once with them. `sendCredentials: false` forces an anonymous read.
 */
async function readPossiblyPublic<T>(
    projectPath: string, sendCredentials: boolean | undefined, read: (credentials: Credentials) => Promise<T>,
): Promise<T> {
    const auth = await unfurlServerAuth({projectPath, sendCredentials, defaultSendCredentials: 'public-aware'})
    try {
        return await read(auth)
    } catch(e) {
        if(auth.sendCredentials || sendCredentials === false) throw e
        forgetProjectVisibility(projectPath)
        return await read({...auth, sendCredentials: true})
    }
}

const unfurlTypesResponsesCache: Record<string, Promise<ExportResponse | undefined> | undefined> = {}
// cloudmap: false leaves the cloudmap's types out of fetchTypeRepositories;
// connections, the environment's connection types by their full names, keeps
// only the cloudmap types whose implementation requirements those meet
type TypesParams = {implementation_requirements?: string | string[], cloudmap?: boolean, connections?: string[]}

export async function unfurlServerGetTypes({file, branch, projectPath, sendCredentials}: ExportParams, _params: TypesParams = {}) {
    // TODO remove when unfurl server types supports params
    const params: Record<string, string | string[] | undefined> = {implementation_requirements: _params.implementation_requirements}
    // TODO don't split when it's working
    const sentFile = file?.split('#')[0]

    const cacheKey = JSON.stringify({branch, projectPath, file: sentFile, ...params})
    if (unfurlTypesResponsesCache[cacheKey]) {
        return await unfurlTypesResponsesCache[cacheKey]
    }

    // cached before the first await, so a concurrent request for the same key shares this one
    const result = (async () => {
        const query: string[] = []

        if(sentFile) {
            query.push(`file=${encodeURIComponent(sentFile)}`)
        }

        Object.entries(params).forEach(([key, value]) => {
            if(value === undefined) return
            if(Array.isArray(value)) {
                value.forEach(v => query.push(`${key}=${encodeURIComponent(v)}`))
            } else {
                query.push(`${key}=${encodeURIComponent(value)}`)
            }
        })

        // pinned to the commit last seen, so later page loads read it from the
        // browser cache; no queueid, since dashboard writes don't change types
        return await readPossiblyPublic(projectPath, sendCredentials, credentials => unfurlServerGet({
            projectPath, endpoint: '/types', branch,
            query, ...credentials, pin: 'stored',
        }))
    })()
    unfurlTypesResponsesCache[cacheKey] = result

    return await result
}

// what cloudmapTypes reads, across the type, its source artifact and that artifact's repository
const CLOUDMAP_SELECT = `/extends,/source,/metadata/title,/metadata/description,/metadata/thumbnail_url,/dependencies,/protocols,/${TOSCA_METADATA_EXTENSION}/implementations`
const PROVIDERS_PATH = `/dependencies/${IMPLEMENTATION_REQUIREMENTS_LABEL}`

// what cloudmapConnections reads, across the service, instantiation and ensemble artifact;
// must match SELECT in testing-shared/cloudmap-services-fixture.py
const CLOUDMAP_SERVICES_SELECT = '/type,/status,/metadata/title,/metadata/description,/instantiated_by,/instantiated,/source,/instantiates'

/**
 * A GET of one of the cloudmap's endpoints (/cloudmap, /cloudmap/facets,
 * /cloudmap/graph) on the cloudmap the page reads: cloudmapSource's project,
 * branch and file, with the user's credentials. With `publicView`, the
 * server's public cloudmaps alone: no project, so none of a dashboard's
 * private records.
 */
export async function getFromCloudmap(endpoint: string, query: string[], {publicView = false} = {}): Promise<unknown> {
    const source = publicView ? (window.gon?.cloudmap === false ? null : {}) : cloudmapSource()
    // a server without a cloudmap: an empty answer, cached like any other
    if(!source) return {}
    const {projectPath = '', branch, cloudmapPath} = source
    if(cloudmapPath) query = [...query, `cloudmap_path=${encodeURIComponent(cloudmapPath)}`]
    // credentials unlock a project's private records; with no project named
    // the server reads its public cloudmaps, and they'd unlock nothing
    return await readPossiblyPublic(projectPath, projectPath ? undefined : false, credentials =>
        unfurlServerGet({projectPath, endpoint, branch, setCurrentBranch: false, query, ...credentials}))
}

/**
 * The address getFromCloudmap reads, for a link a person can open: the same
 * server, cloudmap and branch, without credentials (a browser tab sends its
 * own session's, if any). null on a server without a cloudmap.
 */
export function cloudmapUrl(endpoint: string, query: string[]): string | null {
    const source = cloudmapSource()
    if(!source) return null
    const {projectPath = '', branch, cloudmapPath} = source
    const baseUrl = getOverride(projectPath) || DEFAULT_UNFURL_SERVER_URL
    const params = [
        ...(branch ? [`branch=${encodeURIComponent(branch)}`] : []),
        ...(projectPath ? [`auth_project=${encodeURIComponent(projectPath)}`] : []),
        ...query,
        ...(cloudmapPath ? [`cloudmap_path=${encodeURIComponent(cloudmapPath)}`] : []),
    ]
    return `${baseUrl}${endpoint}?${params.join('&')}`.replace(/^\/+/, '/')
}

export async function getCloudmap(query: string[], options: {publicView?: boolean} = {}): Promise<unknown> {
    const response = await getFromCloudmap('/cloudmap', query, options) as ExportResponse | undefined
    if(response?.followed_truncated) {
        console.warn('/cloudmap stopped following at its cap; some records may be missing', query)
    }
    return response
}

/** /cloudmap/facets on the current cloudmap: getCloudmap's source, grouped and counted. */
export function getCloudmapFacets(query: string[]): Promise<unknown> {
    return getFromCloudmap('/cloudmap/facets', query)
}

const cloudmapTypesPromises: Record<string, Promise<Record<string, CloudmapResourceType>>> = {}

let cloudmapLibrariesPromise: Promise<CloudmapLibrariesResponse | undefined> | undefined

// the type libraries and their repositories, which the types they define don't
// link to; without them the libraries' types are left out, and asked again next time
function fetchCloudmapLibraries() {
    return cloudmapLibrariesPromise ||= (getCloudmap([
        'kind=artifacts',
        `type=${encodeURIComponent(TYPE_LIBRARY)}`,
        'follow=1000',
        'rels=repository',
        `select=${encodeURIComponent('/protocols')}`,
    ]) as Promise<CloudmapLibrariesResponse | undefined>).catch(e => {
        console.warn('Could not fetch the cloudmap type libraries', e)
        cloudmapLibrariesPromise = undefined
        return undefined
    })
}

/**
 * The cloudmap's types a requirement can be filled with: the published
 * blueprints' root types, the types that record a `source` (with that artifact
 * and its repository), and the types libraries define, which record their
 * implementations; with `connections`, only those needing no provider or one
 * of these connection types, or a supertype of one, provides. Once a page for
 * each set of connections; a failure is retried by the next call, and leaves
 * the types fetch without them.
 */
function fetchCloudmapTypes(connections?: string[]) {
    const key = connections ? JSON.stringify([...connections].sort()) : ''
    return cloudmapTypesPromises[key] ||= (async () => {
        try {
            const query = [
                'kind=types',
                `any=${encodeURIComponent(`/source,/${TOSCA_METADATA_EXTENSION}/implementations`)}`,
                'follow=1000',
                `rels=${encodeURIComponent('source,source/repository')}`,
                `select=${encodeURIComponent(CLOUDMAP_SELECT)}`,
            ]
            if(connections) {
                // always the array form: a server without the operator 400s
                // on it, rather than reading it as a path that never exists
                const any = `!${PROVIDERS_PATH},${PROVIDERS_PATH}:>${JSON.stringify(connections)}`
                query.push(`any=${encodeURIComponent(any)}`)
            }
            const [types, libraries] = await Promise.all([getCloudmap(query), fetchCloudmapLibraries()])
            return cloudmapTypes(types as CloudmapResponse | undefined, libraries)
        } catch(e) {
            console.warn('Could not fetch the cloudmap types', e)
            delete cloudmapTypesPromises[key]
            return {}
        }
    })()
}

const cloudmapServicesPromises: Record<string, Promise<CloudmapServicesResponse | undefined> | undefined> = {}

// The services of `type` (a fully qualified name) and the instantiations that
// made them, once per page per type; a failure answers nothing and is retried.
export function fetchCloudmapServices(type: string) {
    if(!cloudmapServicesPromises[type]) {
        cloudmapServicesPromises[type] = (async () => {
            try {
                return await getCloudmap([
                    'kind=services',
                    `type=${encodeURIComponent(type)}`,
                    'follow=1000',
                    'rels=instantiated_by',
                    `select=${encodeURIComponent(CLOUDMAP_SERVICES_SELECT)}`,
                ]) as CloudmapServicesResponse | undefined
            } catch(e) {
                console.warn(`Could not fetch the cloudmap's services of ${type}`, e)
                delete cloudmapServicesPromises[type]
                return undefined
            }
        })()
    }
    return cloudmapServicesPromises[type]
}

export function repoToExportParams(repo: Repository): ExportParams | null {
    let url
    try {
        url = new URL(repo.url)
    } catch (e) {
        // repo.url may be empty or a bare filesystem path (e.g. `unfurl serve --gui`
        // on a local project); nothing to export via unfurl-server in that case.
        return null
    }
    const projectPath = url.pathname.slice(1).replace(/\.git$/, '')

    const [branch, _file] = (url.hash?.slice(1) || '').split(':')
    const file = repo.file || _file

    const result: ExportParams = {branch, projectPath}

    if(file) {
        result.file = file
    }

    return result
}

export function importsAreEqual(a: Repository, b: Repository) {
    return _.isEqual(repoToExportParams(a), repoToExportParams(b))
}

function groupTemplatesByPrimary(typesExportDict: ExportResponse) {
    const appBlueprint = Object.values(typesExportDict.ApplicationBlueprint || {})[0] as {primary: string} | undefined
    if(!appBlueprint) return {}

    try {
        const primary = typesExportDict.ResourceType[appBlueprint.primary]

        if(primary.directives.includes('substitute')) {
            return {
                [primary.name]: {
                    shared: typesExportDict.ResourceTemplate,
                    local: _.mapValues( // dict with cloud provider types => local templates
                        _.mapKeys( // does not account for multiple deployment templates per cloud
                            typesExportDict.DeploymentTemplate,
                            (value: {cloud: string}) => value.cloud
                        ),  (dt: {ResourceTemplate?: object}) => (dt.ResourceTemplate || {}))
                }
            }
        }

    } catch(e) {
        return {}
    }
}

// just assume all repositories are public forn now
export async function fetchTypeRepositories(repositories: Repository[], params?: TypesParams & {tempOnly?: boolean}) {
    const tempOnly = params?.tempOnly; delete params?.tempOnly

    function filterRepositories(repo: Repository) {
        if(tempOnly && !repo.temp) return false
        return true
    }

    const exportParams = repositories
        .filter(filterRepositories)
        .map(repo => repoToExportParams(repo))
        .filter((exportParams): exportParams is ExportParams => exportParams !== null)

    const [typesDictionaries, cloudmapResourceTypes] = await Promise.all([
        Promise.all(exportParams.map(p => unfurlServerGetTypes(p, params))) as Promise<ExportResponse[]>,
        exportParams.length && params?.cloudmap !== false ? fetchCloudmapTypes(params?.connections) : {},
    ])

    let nestedTemplatesByPrimary = {}
    // hopefully this won't hurt too badly if fetch results are small

    const types: Record<string, {_sourceinfo?: {incomplete?: boolean}}> = {}
    const categories: Record<string, unknown> = {}

    // a package these repositories import is at the version they import, which may
    // not define what the cloudmap recorded: its library types aren't offered
    const imported = new Set(typesDictionaries.flatMap(td => Object.keys(td.ResourceType || {}).map(typePackage)).filter(Boolean))
    // nor a library's type that an exported type replaces (std's Route53DNSZone deprecates unfurl-types')
    const deprecated = new Set(typesDictionaries.flatMap(td => Object.values<{metadata?: {deprecates?: string | string[]}}>(td.ResourceType || {})
        .flatMap(type => type.metadata?.deprecates ?? [])))
    const [blueprintTypes, libraryTypes] = _.partition(Object.values(cloudmapResourceTypes) as CloudmapResourceType[], type => type.directives.includes('substitute'))
        .map((list, i) => _.keyBy(i == 1 ? list.filter(type => !imported.has(typePackage(type.name)) && !deprecated.has(type.name)) : list, 'name'))

    if(typesDictionaries.length) {
        // track all templates that might be copied for node substitution later
        nestedTemplatesByPrimary = Object.assign({}, ...typesDictionaries.map(groupTemplatesByPrimary))

        typesDictionaries.forEach((td, i) => {
            // over the first repository's types, as /types?cloudmap= merged them, the
            // blueprints' roots (a nested blueprint); a library's type the repository
            // imports is complete there
            const resourceTypes = i == 0 ? {...libraryTypes, ...td.ResourceType, ...blueprintTypes} : td.ResourceType
            Object.entries(resourceTypes as typeof types).forEach(([key, value]) => {
                if(types[key] && value._sourceinfo?.incomplete) {
                    return
                }

                types[key] = value
            })

            Object.entries(td.Overview?.categories as typeof categories || {}).forEach(([key, value]) => {
                categories[key] = value
            })
        })
    }


    return _.cloneDeep({types, categories, nestedTemplatesByPrimary})
    // return _.cloneDeep(Object.assign.apply(null, typesDictionaries))
}

/*
 * Block until a queued write has actually committed.
 *
 * A queued write is acknowledged when the proxy enqueues it, not when it
 * commits: measured at 2-4ms against a batch that committed ~3s later. Anything
 * that asks GitLab for a pipeline inside that window loses a race it cannot
 * see, because GitLab resolves `ref` to a SHA when the pipeline is *created* --
 * so the job checks out a commit that predates the write and the deployment
 * directory is simply absent. Retrying in the runner cannot help; the SHA is
 * already wrong.
 *
 * The proxy answers 503 while `check_export_queue` still reports Retry (the
 * queue entry's queueid is behind ours) and nothing on this side was retrying.
 * An export carrying the queueid is the same wait reads already do; on success
 * unfurlServerGet stores the new commit, which clears the queueid.
 */
export async function awaitQueuedWrite(projectPath: string, branch?: string, {timeoutMs = 90000, intervalMs = 500} = {}): Promise<string | null> {
    const resolvedBranch = branch || getProjectCurrentBranch(encodeURIComponent(projectPath))
    if(!resolvedBranch) return null

    const before = getLastCommit(projectPath, resolvedBranch)
    /*
     * The write was thrown away before we got here -- noticed by some other
     * read's 409 or by the events stream, both of which reset the queueid. Left
     * at that, the check below sees nothing outstanding and the caller (a
     * deploy) goes ahead on a save that never happened. Report it once.
     */
    if(before?.discarded) {
        setLastCommit(projectPath, resolvedBranch, {...before, discarded: ''})
        // marked, so a caller that can resend on a newer base tells it from any other failure
        throw Object.assign(new Error(`the last change was not saved: ${before.discarded}`), {discarded: true})
    }
    /*
     * A write a 409 made us forget the place of: wait for it first, pinned to the
     * commit and queueid it was queued with, since the stored record no longer
     * holds them (getOwedWrite).
     */
    const owed = getOwedWrite(projectPath, resolvedBranch)
    let landed: string | null = null
    if(owed) {
        try {
            landed = await waitForQueuedExport(projectPath, resolvedBranch, [owed.commit, resolvedBranch, owed.queueid], {timeoutMs, intervalMs})
        } catch(_e) {
            const e = _e as ServerError
            if(e.response?.status == 409 && e.response?.data?.code == 'WRITE_DISCARDED') {
                // the read already recorded the loss (discardQueuedWrite); report it here, once
                clearOwedWrite(projectPath, resolvedBranch)
                const stored = getLastCommit(projectPath, resolvedBranch)
                if(stored?.discarded) setLastCommit(projectPath, resolvedBranch, {...stored, discarded: ''})
                throw Object.assign(new Error(`the last change was not saved: ${e.response.data.message || e.message}`), {discarded: true})
            }
            throw e
        }
        clearOwedWrite(projectPath, resolvedBranch)
    }
    const current = owed ? getLastCommit(projectPath, resolvedBranch) : before
    // no queueid means the write was applied synchronously, or has already
    // been waited on -- either way there is nothing outstanding
    if(!current?.queueid) return landed

    return waitForQueuedExport(projectPath, resolvedBranch, undefined, {timeoutMs, intervalMs})
}

async function waitForQueuedExport(
    projectPath: string, branch: string, lastCommitResult: LastCommitResult | undefined,
    {timeoutMs, intervalMs}: {timeoutMs: number, intervalMs: number}
): Promise<string | null> {
    const deadline = Date.now() + timeoutMs
    for(;;) {
        try {
            const data = await unfurlServerExport({
                format: 'environments', branch, projectPath, lastCommitResult,
            })
            const after = data?.latest_commit ?? null
            /*
             * Waiting on the queueid is necessary but not sufficient: a batch
             * the server could not commit, because its working copy was
             * already dirty, still answers 200 and resolves the queueid. The
             * export says so by appending "-dirty" to latest_commit. A clean,
             * unmoved commit is different -- the patch changed nothing, as
             * when an unchanged draft is saved before deploying -- and the
             * branch already holds everything written.
             */
            if(after?.endsWith('-dirty')) {
                throw new Error(
                    `the server's working copy has uncommitted changes, so it committed nothing (${after.slice(0, 8)}) -- ` +
                    'check its log for "was dirty, not committing or pushing".'
                )
            }
            return after
        } catch(_e) {
            const e = _e as ServerError
            // 503 is the proxy saying the batch has not drained yet. Everything
            // else -- 409 WRITE_DISCARDED included -- belongs to the caller.
            if(e.response?.status != 503 || Date.now() >= deadline) throw e
            const retryAfter = Number(e.response!.headers?.['retry-after']) * 1000
            await new Promise(resolve => setTimeout(resolve, retryAfter > 0 ? retryAfter : intervalMs))
        }
    }
}

/**
 * After a 409 has cleared the stored commit: read the branch again and return
 * the commit it is at now, waiting while the proxy answers 503 (a batch still
 * draining). Null when the export reports none, or a dirty one.
 */
export async function refreshLatestCommit(projectPath: string, branch: string, {timeoutMs = 90000, intervalMs = 500} = {}): Promise<string | null> {
    const deadline = Date.now() + timeoutMs
    for(;;) {
        try {
            const data = await unfurlServerExport({format: 'environments', branch, projectPath, unpinned: true})
            const after: string | undefined = data?.latest_commit
            return after && !after.endsWith('-dirty') ? after : null
        } catch(_e) {
            const e = _e as ServerError
            if(e.response?.status != 503 || Date.now() >= deadline) throw e
            const retryAfter = Number(e.response!.headers?.['retry-after']) * 1000
            await new Promise(resolve => setTimeout(resolve, retryAfter > 0 ? retryAfter : intervalMs))
        }
    }
}

export async function unfurlServerUpdate({method, projectPath, branch, patch, commitMessage, variables, sync}: {
    method: string
    projectPath: string
    branch?: string
    patch: unknown
    commitMessage?: string
    variables?: Record<string, unknown>
    sync?: boolean
}) {
    if (!branch) {
        throw new Error(`Update Unfurl Server: branch is required (method=${method}, projectPath=${projectPath})`)
    }
    const baseUrl = getOverride(projectPath) || DEFAULT_UNFURL_SERVER_URL
    const username = window.gon.current_username
    // `|| {}`: a prior 409 can leave nothing stored, and destructuring undefined
    // throws a TypeError naming the bundler's import instead of the real problem,
    // which the check just below already states plainly.
    let {commit, queueid, when} = getLastCommit(projectPath, branch) || {}
    if (!commit) {
        throw new Error('Update Unfurl Server: no commit found for update, unable to proceed')
    }
    let password = await fetchUserAccessToken()
    await healthCheckErrorHelper(projectPath)

    const body: Record<string, unknown> = {
        ...variables,
        branch,
        latest_commit: commit,
        patch,
        commit_msg: commitMessage || method,
    }
    // Omitting queueid forces the server to process the patch synchronously and
    // enforce the optimistic latest_commit lock (returning 409 on conflict)
    // rather than queueing the work.
    if (!sync) {
        body.queueid = queueid || 0
    }

    const headers = createHeaders({username, password})
    headers['Content-Type'] = 'application/json'
    let url = `${baseUrl}/${method}`.replace(/^\/+/, '/')
    url += `?auth_project=${encodeURIComponent(projectPath)}`

    let data: {commit?: string, queueid?: number, [key: string]: unknown}

    // The counter moves when this request arrives; our queueid reaches storage
    // a round trip later. Until it does, a supersession describing this very
    // write is indistinguishable from someone else's.
    beginWrite(projectPath, branch)
    try {
        data = (await doXhr(projectPath, 'POST', url, body, headers))!.data
    } catch(_e) {
        const e = _e as ServerError
        if(e.response?.status == 409) {
            // an earlier write of ours still in the queue must not be forgotten with the record
            const stored = getLastCommit(projectPath, branch)
            if(stored?.commit && stored.queueid) setOwedWrite(projectPath, branch, {commit: stored.commit, queueid: stored.queueid})
            /*
             * Clear the stored commit *and* queueid. Resetting the queueid to 0
             * and keeping the commit does not work: inc_queueid's script fails
             * any request whose queueid is below the key's current value
             * (`if last_queueid > queueid then return "error"`), so 0 loses
             * against a key that has already advanced -- forever. Only a fresh
             * export can supply a commit/queueid pair the server will accept.
             */
            setLastCommit(projectPath, branch, undefined)
        }

        // The server explains itself in the body ({code, message}) -- "stale queueid",
        // or which upstream status discarded a queued write. axios only ever sets
        // e.message to "Request failed with status code N", and callers interpolate
        // e.message straight into what the user reads, so prefer the body's message.
        const serverMessage = e.response?.data?.message
        if(serverMessage) e.message = serverMessage

        throw e
    } finally {
        // reopened below with the new queueid, which re-evaluates the counter
        endWrite(projectPath, branch)
    }

    // a write that got through supersedes one discarded before it
    if(data.commit) {
        setLastCommit(projectPath, branch, {...data, discarded: ''})
    } else if(typeof data.queueid !== 'undefined') {
        // Rust-proxy queued response: {queueid: N} with no commit. The
        // patch is enqueued against the latest_commit we sent and Python
        // hasn't applied it yet. Keep that latest_commit as our stored
        // commit so subsequent requests carry it, and bump the queueid
        // so the next request takes inc_queueid's normal path instead of
        // tripping the "pending batch" sync-write rejection.
        setLastCommit(projectPath, branch, {commit, queueid: data.queueid, when, discarded: ''})
        // the entry just written is the watch set; ensureWatching re-reads it
        // and no-ops when it has not changed
        ensureWatching(projectPath, baseUrl)
    } else {
        throw new Error('Update Unfurl Server: failed to set last commit')
    }
    setProjectCurrentBranch(projectPath, branch)
    return data
}
