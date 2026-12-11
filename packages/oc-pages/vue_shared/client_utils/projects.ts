import gql from 'graphql-tag'
import graphqlClient from 'oc/graphql_shim'
import axios from '~/lib/utils/axios_utils'
import {DEFAULT_UNFURL_SERVER_URL, unfurlServerUrlOverride} from '../storage-keys'
import * as semver from 'semver'

const BRANCH_CACHE_DURATION = 1000 * 60 * 5 // 5 minutes

// GitLab takes either a numeric id or the url-encoded path
export type ProjectId = number | string

// What setLastCommit keeps per branch in sessionStorage.
export interface StoredCommit {
    commit?: string
    queueid?: number
    when?: string
    supersedes?: string
    stale?: boolean
    // why the last queued write was thrown away, until a caller that depends on
    // it (awaitQueuedWrite) has reported it or a later write has succeeded
    discarded?: string
}

// [commit, branch, queueid, changed] -- see fetchLastCommit
export type LastCommitResult = [string | undefined, string | undefined, number | undefined, boolean?]

export interface Branch {
    name: string
    default?: boolean
    commit?: {id: string, created_at?: string}
}

export interface ProjectInfo {
    id?: number
    name?: string
    default_branch?: string
    visibility?: string
    [key: string]: unknown
}

interface MergeRequestOptions {
    branch?: string
    target?: string
    title?: string
    description?: string
    labels?: string | string[]
    state?: string
}

type AccessOptions = {accessToken?: string}

function generateConfig(options?: AccessOptions) {
    if(options?.accessToken) {
        return {headers: {
            'PRIVATE-TOKEN': options.accessToken
        }}
    }
}


const projectInfos: Record<ProjectId, Promise<ProjectInfo> | undefined> = {}
const branchesData: Record<ProjectId, Promise<Branch[]> | undefined> = {}

// default branches are persisted to sessionStorage (like get/setLastCommit)
// so a page load can resolve the default branch without a /branches round-trip
function defaultBranchSessionStorageKey(projectId: ProjectId) {
    return `${projectId}.default_branch`
}

export function setProjectDefaultBranch(projectId: ProjectId, branch: string | undefined) {
    if (branch === undefined) {
        delete sessionStorage[defaultBranchSessionStorageKey(projectId)]
    } else {
        sessionStorage[defaultBranchSessionStorageKey(projectId)] = JSON.stringify(branch)
    }
}

export function getProjectDefaultBranch(projectId: ProjectId): string | undefined {
    let result
    try {
        result = JSON.parse(sessionStorage[defaultBranchSessionStorageKey(projectId)])
    } catch (e) { }
    return result
}

// the branch the unfurl server actually used for a project's export when the
// request didn't pin one — reported by the server in the export response and
// recorded by unfurlServerGet. Kept separate from default_branch: an explicit
// ?branch= request must never overwrite it.
function currentBranchSessionStorageKey(projectId: ProjectId) {
    return `${projectId}.current_branch`
}

export function setProjectCurrentBranch(projectId: ProjectId, branch: string | undefined) {
    if (branch === undefined) {
        delete sessionStorage[currentBranchSessionStorageKey(projectId)]
    } else {
        sessionStorage[currentBranchSessionStorageKey(projectId)] = JSON.stringify(branch)
    }
}

export function getProjectCurrentBranch(projectId: ProjectId): string | undefined {
    let result
    try {
        result = JSON.parse(sessionStorage[currentBranchSessionStorageKey(projectId)])
    } catch (e) { }
    return result
}

export async function fetchProjects(options: AccessOptions & {minAccessLevel?: number} = {}) {
    // TODO this probably doesn't need access level 40
    const {minAccessLevel} = options

    let _minAccessLevel = minAccessLevel ?? 40

    let result = (await axios.get(`/api/v4/projects?min_access_level=${_minAccessLevel}`, generateConfig(options)))?.data
    const dashboards = (await axios.get('/api/v4/dashboards?min_access_level=10', generateConfig(options))).data
        .map((dashboardProject: {path_with_namespace: string}) => dashboardProject.path_with_namespace)

    result = result.filter((project: {path_with_namespace: string}) => !dashboards.includes(project.path_with_namespace))
    return result
}

export async function fetchRegistryRepositories(projectId: ProjectId, options?: AccessOptions) {
    return (await axios.get(`/api/v4/projects/${projectId}/registry/repositories?per_page=99999`, generateConfig(options)))?.data
}

export async function fetchRepositoryBranches(projectId: ProjectId, options?: AccessOptions): Promise<Branch[]> {
    const result: Branch[] = (await axios.get(`/api/v4/projects/${projectId}/repository/branches?per_page=99999`, generateConfig(options)))?.data
    const defaultBranch = result.find(branch => branch.default)
    if(defaultBranch) setProjectDefaultBranch(projectId, defaultBranch.name)
    return result
}

export async function fetchRepositoryTags(projectId: ProjectId, options?: AccessOptions) {
    return (await axios.get(`/api/v4/projects/${projectId}/repository/tags?per_page=99999`, generateConfig(options)))?.data
}

export async function fetchCurrentTag(projectId: ProjectId) {
    let tags: {name: string}[] = await fetchRepositoryTags(projectId)

    tags = tags.filter(t => semver.valid(t.name))

    tags.sort((a,b) => semver.compare(a.name, b.name))

    return tags.pop()
}

export async function fetchProjectInfo(projectId: ProjectId, options?: AccessOptions): Promise<ProjectInfo | null> {
    if(!window.gon.unfurl_gui) {
        let result
        if(result = projectInfos[projectId]) {
            return result
        }
        const promise = async(): Promise<ProjectInfo> => (await axios.get(`/api/v4/projects/${projectId}`, generateConfig(options)))?.data

        return projectInfos[projectId] = promise().then(projectInfo => {
            if(projectInfo.default_branch) {
                setProjectDefaultBranch(projectId, projectInfo.default_branch)
                setProjectDefaultBranch(projectInfo.id!, projectInfo.default_branch)
            }
            return projectInfo
        })
    } else {
        if(typeof projectId != 'string') return null

        return {name: projectId.split(/(%2F|\/)/).pop()}
    }
}

export async function fetchProjectPipelines(projectId: ProjectId, options?: AccessOptions) {
    return (await axios.get(`/api/v4/projects/${projectId}/pipelines`, generateConfig(options)))?.data
}

export async function fetchProjectAccessTokens(projectId: ProjectId) {
    return (await axios.get(`/api/v4/projects/${projectId}/access_tokens`))?.data
}

export async function fetchCommit(projectId: ProjectId, commitHash: string) {
    return (await axios.get(`/api/v4/projects/${projectId}/repository/commits/${commitHash}`))?.data
}


export async function fetchBranches(projectId: ProjectId): Promise<Branch[]> {
    // saves the default branch to sessionStorage if it finds one, and caches the branchesData for BRANCH_CACHE_DURATION
    let result
    if(result = branchesData[projectId]) {
        return result
    }
    const promise = async (): Promise<Branch[]> => (await axios.get(`/api/v4/projects/${projectId}/repository/branches`))?.data

    setTimeout(() => delete branchesData[projectId], BRANCH_CACHE_DURATION)
    return branchesData[projectId] = promise().catch((e: {response?: {status?: number}}) => {
        // 404 means the project has no repository -- it was created moments
        // ago, or it isn't at the path we looked for. Every caller treats the
        // result as a list and copes with an empty one, whereas raising
        // surfaces two calls up in fetchProjectEnvironments' catch as
        // "Could not fetch project environments", which describes neither.
        if(e?.response?.status != 404) throw e
        // don't let a transient 404 sit in the cache for BRANCH_CACHE_DURATION
        delete branchesData[projectId]
        return []
    }).then(branches => {
        if (!Array.isArray(branches)) return []
        const defaultBranch = branches.length == 1? branches[0]: branches.find(b => b.default)
        if(defaultBranch) {
            setProjectDefaultBranch(projectId, defaultBranch.name)
        }
        return branches
    })
}


function commitSessionStorageKey(projectId: ProjectId, branch: string | undefined) {
    return `${projectId}#${branch}.latest_commit`
}

export function setLastCommit(projectId: ProjectId, branch: string | undefined, commit_data: StoredCommit | undefined) {
    if (commit_data === undefined) {
        delete sessionStorage[commitSessionStorageKey(projectId, branch)]
    } else {
        // `stale` -- not `supersedes`, which is a different fact about the
        // commit -- means a superseded frame told us another write was queued
        // from this base. It has to persist: it is what keeps the branch out of
        // the watch set across reconnects, and only a fresh read clears it,
        // because only a fresh read has the data we are missing.
        let {commit, queueid, when, supersedes, stale, discarded} = commit_data
        if (supersedes === undefined) {
            // The commit this one replaces, so fetchLastCommit can tell "/branches
            // hasn't caught up with a write we just made" (it reports exactly this)
            // from "something else moved the branch on" (it reports anything else).
            // Carried forward when the commit is unchanged so a repeated write
            // doesn't make us forget what we superseded.
            const previous = getLastCommit(projectId, branch)
            supersedes = previous?.commit === commit ? previous?.supersedes : previous?.commit
        }
        if (!queueid) {
            queueid = 0
        }
        // carried forward like supersedes: a routine read after the discard
        // must not erase the only record that a write was lost
        if (discarded === undefined) {
            discarded = getLastCommit(projectId, branch)?.discarded
        }
        sessionStorage[commitSessionStorageKey(projectId, branch)] =
            JSON.stringify({commit, queueid, when, supersedes, stale, discarded: discarded || undefined})
    }
}

/*
 * A write this tab queued and has not yet seen land, kept apart from the stored
 * commit. Every writer of that record builds it afresh, and a 409 clears it, so
 * an earlier write still in the queue would be forgotten there: awaitQueuedWrite
 * reported nothing outstanding and a deploy went ahead before the save landed.
 * It leaves only when awaitQueuedWrite sees the write land or learns it was lost.
 */
export interface OwedWrite {commit: string, queueid: number}

function owedWriteKey(projectId: ProjectId, branch: string | undefined) {
    return `${projectId}#${branch}.owed_write`
}

export function getOwedWrite(projectId: ProjectId, branch: string | undefined): OwedWrite | undefined {
    try {
        return JSON.parse(sessionStorage[owedWriteKey(projectId, branch)])
    } catch (e) {
        return undefined
    }
}

/** Records `owed` unless a later write on the same base is already owed (it implies this one). */
export function setOwedWrite(projectId: ProjectId, branch: string | undefined, owed: OwedWrite) {
    const current = getOwedWrite(projectId, branch)
    if (current && current.commit == owed.commit && current.queueid >= owed.queueid) return
    sessionStorage[owedWriteKey(projectId, branch)] = JSON.stringify(owed)
}

export function clearOwedWrite(projectId: ProjectId, branch: string | undefined) {
    delete sessionStorage[owedWriteKey(projectId, branch)]
}

/*
 * What is queued against each base commit on a branch -- the fact `/branches`
 * cannot report, knowing only where the repo is.
 *
 * Fail-soft: null on any failure, since no read should fail for this. A server
 * with no proxy answers `{commits: {}}`, which is true rather than a stub:
 * with no queue, nothing is ever pending.
 */
// unfurl-server URLs that have no write queue to ask about
const noQueueState = new Set<string>()

export async function fetchQueueState(projectPath: string, branch: string | undefined): Promise<Record<string, {new_commit?: string}> | null> {
    const base = unfurlServerUrlOverride(projectPath) || DEFAULT_UNFURL_SERVER_URL
    const url = `${base}/queue_state?auth_project=${encodeURIComponent(projectPath)}`
        + `&branch=${encodeURIComponent(branch!)}`

    if (noQueueState.has(base)) return null
    try {
        const {data} = await axios.get(url.replace(/^\/+/, '/'))
        return data?.commits || null
    } catch (e) {
        // no write queue here (the Python server alone has no such route; the proxy without Redis answers 503):
        // stop asking for the rest of the page's life
        const status = (e as {response?: {status?: number}})?.response?.status
        if (status == 404 || status == 503) noQueueState.add(base)
        return null
    }
}

// The newest commit unfurl-server made from `id`: each batch records the commit it produced against the commit it was
// written from, so /branches lagging several writes behind is corrected by following them. A commit made elsewhere (a
// deploy job's push, a merge) has no entry, and the chain stops there.
function followQueueChain(id: string, queued: Record<string, {new_commit?: string}> | null): string {
    let current = id
    const seen = new Set([id])
    for (let next = queued?.[current]?.new_commit; next && !seen.has(next); next = queued?.[current]?.new_commit) {
        seen.add(next)
        current = next
    }
    return current
}

// Returns [commit, branch, queueid, changed] where `changed` is true iff this
// call wrote a different commit to sessionStorage than was there before. Callers
// can use this flag as a "has the upstream moved since we last looked?" signal
// without needing to read sessionStorage themselves (which would race with our
// own writeback below).
export async function fetchLastCommit(projectPath: string, _branch?: string): Promise<LastCommitResult> {
    const projectId = encodeURIComponent(projectPath)
    const branch = _branch || await getOrFetchCurrentBranch(projectId)
    let lastInSessionStorage = getLastCommit(projectPath, branch)
    if (lastInSessionStorage?.queueid) {
        // if there's queueid > 0, it means we have an in-flight commit
        return [lastInSessionStorage.commit, branch, lastInSessionStorage.queueid, false]
    }

    // Asked every time, not only with a fresh /branches: a cached branch list is older still, and the queue is what
    // corrects it. A server with no queue is asked once (fetchQueueState).
    const [branches, queued] = await Promise.all([
        fetchBranches(projectId),
        fetchQueueState(projectPath, branch),
    ])

    const {commit, name} = branches.find(b => branch? b.name == branch: b.default) || branches.find(b => b.name == 'main') || {} as Partial<Branch>
    const {id, created_at} = commit || {} as Partial<NonNullable<Branch['commit']>>  // note: same as committed_date

    // A `-dirty` suffix from /branches means the on-disk working tree was
    // uncommitted at the time of the lookup, so the sha is not a commit we
    // could ever have superseded; trust the API value unconditionally.
    const isDirty = typeof id === 'string' && id.endsWith('-dirty')
    if (isDirty) {
        // eslint-disable-next-line no-console -- deliberate diagnostic, see above
        console.debug(`fetchLastCommit got dirty commit: ${projectPath}#${name} -> ${id}`)
    }
    // Keep ours only while the API is still reporting the commit ours replaced.
    // This used to compare the API's committed_date against a wall-clock stamp
    // taken when we cached the value; those measure different things, so a
    // commit pushed by CI (its date older than our last cache write) lost the
    // comparison and the stale commit was pinned for the rest of the session.
    if (lastInSessionStorage?.commit && !isDirty && id === lastInSessionStorage.supersedes) {
        return [lastInSessionStorage.commit, branch, lastInSessionStorage.queueid, false]
    }
    /*
     * Only this sha's entry means anything: the queue key, and the counter in
     * it, are per base commit, so an entry for another sha is a fact about
     * someone else's base.
     *
     * `new_commit` is the one rule here that changes what we store -- a batch
     * against this commit already produced another, which `/branches` will not
     * report until the push propagates. The queue's other answers are
     * informational on this path: we reach it only with nothing in flight, so
     * there is no queueid of ours for a larger one to invalidate and none for
     * a `discarded` entry to strip.
     */
    const current = !isDirty && id !== undefined ? followQueueChain(id, queued) : id

    const changed = current !== lastInSessionStorage?.commit
    setLastCommit(projectPath, branch, {commit: current, queueid: 0, when: created_at})
    return [current, name, 0, changed]
}

/*
 * A queued write we were waiting on will never land: drop the queueid so the
 * next read takes the ordinary path, but keep the commit, which the backend
 * rolled the batch back to and is still current.
 *
 * Shared by the 409 WRITE_DISCARDED response and the `discarded` event, which
 * are the same situation reached two ways.
 */
export function discardQueuedWrite(projectId: ProjectId, branch: string | undefined, reason?: string) {
    const stored = branch && getLastCommit(projectId, branch)
    const owed = branch ? getOwedWrite(projectId, branch) : undefined
    // after a 409 cleared the stored commit, the owed write is the only record
    // that this tab was waiting on anything
    if (!stored && !owed) return false
    if (owed) clearOwedWrite(projectId, branch)

    setLastCommit(projectId, branch, {...(stored || {}), queueid: 0, discarded: reason || 'a queued update was discarded'})
    return true
}

export function getLastCommit(projectId: ProjectId, branch: string | undefined): StoredCommit | undefined {
  let lastInSessionStorage
  try {
    lastInSessionStorage = JSON.parse(sessionStorage[commitSessionStorageKey(projectId, branch)])
  } catch (e) { }
  return lastInSessionStorage
}

/**
 * The paths GitLab's compare from `from` to `to` changed, or null when it can't
 * be read -- standalone has no GitLab API, so callers must treat null as "unknown".
 */
export async function fetchChangedPaths(projectPath: string, from: string, to: string): Promise<string[] | null> {
    try {
        const {data} = await axios.get(
            `/api/v4/projects/${encodeURIComponent(projectPath)}/repository/compare`,
            {params: {from, to}}
        )
        const diffs: {old_path?: string, new_path?: string}[] | undefined = data?.diffs
        if(!Array.isArray(diffs)) return null
        return diffs.flatMap(d => [d.old_path, d.new_path]).filter((p): p is string => !!p)
    } catch(e) {
        return null
    }
}

export async function fetchBranch(projectId: ProjectId, branch: string) {
    const result: Branch = (await axios.get(`/api/v4/projects/${projectId}/repository/branches/${branch}`))?.data
    if(result.default) {
        setProjectDefaultBranch(projectId, branch)
    }
    return result
}

export async function createBranch(projectId: string, branch: string, ref?: string) {
    const _ref = ref || await getOrFetchDefaultBranch(projectId)

    const response = await axios.post(`/api/v4/projects/${projectId}/repository/branches`, {branch, ref: _ref}, {validateStatus() {return true}})

    let commitId

    if (response.status === 400 && /already exists/i.test(response.data?.message || '')) {
        console.warn(`createBranch: branch '${branch}' already exists on ${projectId}; using existing branch`)
        const existing = await fetchBranch(projectId, branch)
        commitId = existing?.commit?.id
    } else if (response.status >= 400) {
        console.error(response.data)
        throw new Error(`Couldn't create branch '${branch}'`)
    } else {
        commitId = response.data?.commit?.id
    }

    if (commitId) {
        setLastCommit(decodeURIComponent(projectId), branch, {commit: commitId})
    }

    // the cached list predates the new branch; without it fetchLastCommit falls
    // back to the default branch's commit
    delete branchesData[projectId]

    return response.data
}

export async function generateProjectAccessToken(projectId: ProjectId, options?: {name?: string, scopes?: string[], expires_at?: string}) {
    const _options: Record<string, unknown> = Object.assign({
        name: 'DashboardProjectAccessToken',
        scopes: ['read_repository', 'read_registry'],
        // 19.3 rejects a create without this: ResourceAccessTokens::CreateService
        // requires expires_at, and require_personal_access_token_expiry leaves no
        // permissive branch. The ceiling is 365 days; stop a day short so a leap
        // year or a timezone rounding can't push the value over it.
        expires_at: new Date(Date.now() + 364 * 864e5).toISOString().slice(0, 10)
    }, options)
    _options.id = projectId
    return (await axios.post(`/api/v4/projects/${projectId}/access_tokens`, _options))?.data?.token
}

const query = gql`
query getContainerRepositories($fullPath: ID!) {
    project(fullPath: $fullPath) {
        __typename
        id
        containerRepositoriesCount
        containerRepositories {
          __typename
          nodes {
            id
            name
            path
            status
            location
            __typename
          }
        }
    }
}
`

export async function fetchContainerRepositories(fullPath: string) {
    const response = await graphqlClient.query({
        query,
        variables: {fullPath}
    })

    const nodes = response.data?.project?.containerRepositories?.nodes || []
    return nodes
}

const getUserPermissions = gql`
        query userPermissions($projectPath: ID!) {
            project(fullPath: $projectPath) {
                userPermissions {
                    pushCode
                    __typename
                }
            }
        }`


export async function fetchUserHasWritePermissions(projectPath: string): Promise<boolean> {

    // #!if !standalone
    const result = await graphqlClient.query({
        query: getUserPermissions,
        variables: {projectPath},
        errorPolicy: 'all'
    })

    return result?.data?.project?.userPermissions?.pushCode ?? false
    // #!endif

    return true
}

export async function createMergeRequest(projectId: ProjectId, {branch, target, title, description, labels}: MergeRequestOptions) {
    const body: Record<string, string | undefined> = {}
    body['source_branch'] = branch
    body['target_branch'] = target
    body['title'] = title

    if(description) {
        body['description'] = description
    }

    if(labels) {
        const _labels = Array.isArray(labels)? labels.join(','): labels
        body['labels'] = _labels
    }

    return (await axios.post(`/api/v4/projects/${projectId}/merge_requests`, body))?.data
}

export async function listMergeRequests(projectId: ProjectId, {branch, target, labels, state}: MergeRequestOptions) {
    const params: string[] = []
    if(branch) {
        params.push(`source_branch=${branch}`)
    }
    if(target) {
        params.push(`target_branch=${target}`)
    }
    if(labels) {
        const _labels = Array.isArray(labels)? labels.join(','): labels
        params.push(`labels=${_labels}`)
    }
    if(state) {
        params.push(`state=${state}`)
    }

    return (await axios.get(`/api/v4/projects/${projectId}/merge_requests?${params.join('&')}`))?.data
}

export async function setMergeRequestReadyStatus(projectId: ProjectId, {branch, target, labels, state, status}: MergeRequestOptions & {status?: boolean | string}) {
    const wip = status === false || status == 'wip'
    const [mr]: {iid: number, title: string}[] = await listMergeRequests(projectId, {branch, target, labels, state})

    let title = mr.title.replace(/^\[Draft\]\s+/, '')
    if(wip) title = `[Draft] ${title}`
    return await axios.put(`/api/v4/projects/${projectId}/merge_requests/${mr.iid}`, {title})
}

export async function listProjectFiles(projectPath: string, {branch}: {branch?: string} = {}) {
    const _branch = branch || await getOrFetchDefaultBranch(encodeURIComponent(projectPath))
    return (await axios.get(`/${projectPath}/-/files/${_branch}?format=json`)).data
}

export async function getOrFetchDefaultBranch(projectId: ProjectId) {
    let result = getProjectDefaultBranch(projectId)
    if(!result) {
        await fetchBranches(projectId) // force population if not already cached
        result = getProjectDefaultBranch(projectId)
    }
    return result
}

// resolution for callers that want "the branch the server is serving this
// project from": prefer the branch a previous export response reported using,
// fall back to the default branch
export async function getOrFetchCurrentBranch(projectId: ProjectId) {
    return getProjectCurrentBranch(projectId) || await getOrFetchDefaultBranch(projectId)
}
