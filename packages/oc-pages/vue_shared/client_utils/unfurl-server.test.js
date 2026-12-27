// Tests for unfurlServerExport / unfurlServerUpdate, focused on sessionStorage
// state through the export → update flow and the 409-conflict cleanup.
//
// Three modes selected by env vars (read at module load):
//   - unset             → mock mode: jest.mock returns stub axios; tests set responses inline
//   - OC_URL=...        → gui mode: real axios against `unfurl serve --gui` (no GitLab API)
//   - OC_URL=...
//     GITLAB_TOKEN=...  → cloud mode: real axios against a full backend (GitLab + unfurl server
//                         at the same origin). The presence of GITLAB_TOKEN is what flips
//                         gui→cloud, since gui mode short-circuits auth and doesn't need one.
//
// OC_URL serves a double role: jest.config.js reads it to set jsdom's document
// origin AND we use it here as the axios baseURL. Single value avoids the
// CORS-preflight trap of pointing jsdom at one origin and axios at another.
//
// Live modes also need:
//   TEST_PROJECT_PATH — sacrificial project the test can write branches/commits on
//
// Optional:
//   UNFURL_SERVER_URL_PREFIX — explicit override for the unfurl server path prefix
//     used to build /export, /update_environment, etc. URLs (default for cloud mode
//     is '/services/unfurl-server'; gui mode defaults to '/'). Set this when the
//     backend routes unfurl server somewhere non-standard.
//
// Test bodies assert only on outcomes (return value shape + sessionStorage).
// Mock-only parameter assertions are guarded by `if (MODE === 'mock')`.

// .setupTests.js sets window.gon.unfurl_server_url before this file's imports
// run — necessary because DEFAULT_UNFURL_SERVER_URL is evaluated at module-load
// time. Only overridden when the storage-keys default ('/services/unfurl-server')
// is wrong: gui mode needs '/', or UNFURL_SERVER_URL_PREFIX forces a specific value.
// The MODE-dependent gon fields (unfurl_gui, current_username) are set in beforeAll
// below since they're read at call-time, not load-time.
/// OC_URL=http://localhost:8081 TEST_PROJECT_PATH=local:/tmp/unfurl_gui/jest
// user-20231211T213336237Z/dashboard TEST_USERNAME=adam yarn jest packages/oc-pages/vue_shared/client_utils/unfurl-server.test.js --runInBand
jest.mock('~/lib/utils/axios_utils', () => {
    const ocUrl = process.env.OC_URL
    if (ocUrl) {
        const realAxios = jest.requireActual('axios').default || jest.requireActual('axios')
        const instance = realAxios.create({
            baseURL: ocUrl,
            headers: process.env.GITLAB_TOKEN ? {'PRIVATE-TOKEN': process.env.GITLAB_TOKEN} : {},
            // Leave validateStatus at the axios default (throw on non-2xx) so
            // unfurlServerUpdate's 409 catch block actually fires. createBranch
            // sets its own per-request validateStatus override, so it doesn't
            // need a global one here.
        })
        return instance
    }
    return {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
        delete: jest.fn(),
    }
})

import axios from '~/lib/utils/axios_utils'
import { unfurlServerExport, unfurlServerUpdate, unfurlServerGetTypes, awaitQueuedWrite, refreshLatestCommit, pinParams } from './unfurl-server'
import { createBranch, fetchLastCommit, getLastCommit, setLastCommit, getProjectCurrentBranch, setProjectCurrentBranch, getProjectDefaultBranch } from './projects'
import { applyEvent, setStaleHandler } from './unfurl-server-events'
import { trackWrittenEnvironments } from './written-environments.testutil'

const MODE = process.env.OC_URL
    ? (process.env.GITLAB_TOKEN ? 'cloud' : 'gui')
    : 'mock'

const TEST_PROJECT = process.env.TEST_PROJECT_PATH || 'fixtures/test-project'
const TEST_BRANCH  = process.env.TEST_BRANCH       || 'main'

// Default to an add-empty-environment patch dispatched via update_environment —
// safe against any project (no dependency on existing templates/resources) and
// produces a real commit so the update tests can observe sessionStorage advance.
// Each call returns a fresh patch with a unique env name to ensure successive
// updates actually mutate state instead of no-op'ing.
const TEST_METHOD = process.env.TEST_METHOD || 'update_environment'
function makeTestPatch() {
    if (process.env.TEST_PATCH_JSON) return JSON.parse(process.env.TEST_PATCH_JSON)
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    return [{
        __typename: 'DeploymentEnvironment',
        name: `test-env-${suffix}`,
        connections: {},
        instances: {},
    }]
}
const TEST_PATCH = makeTestPatch()

// Live modes hit a real backend whose queue worker can take a few seconds
// to drain; the queued-update→export round-trip in particular runs ~6s.
// Set at module level so it applies to tests registered during describe-time.
if (MODE !== 'mock') jest.setTimeout(30000)

// The rust unfurl-server proxy enqueues every update POST that has a
// `queueid` field and a background worker drains the queue, holding a
// per-project lock while it forwards to the Python backend. Subsequent
// sync writes during that window get 409 "pending batch"; subsequent
// queued writes can get 409 "queueid conflict" if the queue key has
// already been recorded. Tests that fire multiple updates back-to-back
// need to give the worker time to drain in between. The default tolerates
// the rust proxy's own batch-window default of 3s (rust/server/src/config.rs);
// anything testing-shared/unfurl-server.mjs starts is given 1, as is CI, so
// this fallback only covers a server started by hand. Mock mode has no real
// worker, so this is a no-op.
async function letQueueDrain(ms) {
  if (MODE === 'mock') return
  if (ms === undefined) {
    // Worst case: enqueue happens at t=0, worker wakes after batch_window,
    // checks every 250ms, forwards to Python, Python commits (~1s), updates
    // queue key. Empirically 2× the window + 2s covers it -- 4s at the window
    // the harness and CI use. It is wall-clock either way, so this is the knob
    // to turn if the suite feels slow.
    const win = parseFloat(process.env.UNFURL_BATCH_WINDOW_SECS || '3')
    ms = Math.max(2000, Math.ceil(win * 1000) * 2 + 2000)
  }
  await new Promise(r => setTimeout(r, ms))
}

beforeAll(() => {
    Object.assign(window.gon, {
        unfurl_gui: MODE === 'gui',
        current_username: process.env.TEST_USERNAME || 'tester',
    })
})

beforeEach(async () => {
    sessionStorage.clear()
    if (MODE === 'mock') {
        axios.get.mockReset()
        axios.post.mockReset()
    } else {
        // Give the rust proxy's batch worker time to drain the prior
        // test's queue items before we start this one. The new flush-on-
        // export server behaviour blocks the *export* path until drain,
        // but POST /update_environment still races: if the worker is mid-
        // batch when this test's first POST fires, the proxy 409s
        // ("pending batch") or fails the queueid check.
        await letQueueDrain()
    }
})

const writtenEnvironments = MODE !== 'mock' && process.env.TEST_PROJECT_PATH
    ? trackWrittenEnvironments(TEST_PROJECT, TEST_BRANCH)
    : null

beforeAll(() => writtenEnvironments?.start())

afterAll(async () => {
    if (!writtenEnvironments) return
    await letQueueDrain()
    sessionStorage.clear()
    await writtenEnvironments.remove()
}, 120000)

function mockBranchesResponse(commitId = 'commit-A', branch = TEST_BRANCH) {
    // GitLab returns the list of branches; fetchBranches walks it looking for default
    // or the named branch, then fetchLastCommit uses .commit.id + .created_at.
    return {
        data: [{
            name: branch,
            default: true,
            commit: {id: commitId, created_at: '2026-05-14T00:00:00.000Z'},
        }],
    }
}

function mockExportResponse(latestCommit = 'commit-A', branch = TEST_BRANCH) {
    // Shape doesn't matter for these tests — unfurlServerExport returns it verbatim.
    // Include latest_commit and branch by default: the response-side sessionStorage
    // seed keys off the server-reported branch and skips the writeback without it.
    return {data: {ResourceTemplate: {}, DeploymentTemplate: {}, ApplicationBlueprint: {}, latest_commit: latestCommit, branch}}
}

describe('unfurlServerExport seeds sessionStorage with the branch HEAD commit', () => {
    test('export populates getLastCommit for the branch', async () => {
        if (MODE === 'mock') {
            axios.get.mockImplementation((url) => {
                if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
                if (url.includes('/export'))             return Promise.resolve(mockExportResponse())
                return Promise.reject(new Error(`unexpected GET: ${url}`))
            })
        }

        await unfurlServerExport({
            format: 'environments',
            projectPath: TEST_PROJECT,
            branch: TEST_BRANCH,
        })

        const stored = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(stored).toBeTruthy()
        expect(stored.commit).toBeTruthy()
        if (MODE === 'mock') expect(stored.commit).toBe('commit-A')
    })

    test('export never hits the GitLab branches endpoint', async () => {
        // unfurlServerExport doesn't call fetchLastCommit anymore: it uses the
        // sessionStorage cache (if any) and the response's latest_commit only.
        // No upfront /repository/branches round-trip should ever happen.
        if (MODE === 'mock') {
            axios.get.mockImplementation((url) => {
                if (url.includes('/export')) return Promise.resolve(mockExportResponse())
                return Promise.reject(new Error(`unexpected GET: ${url}`))
            })
        }

        await unfurlServerExport({
            format: 'environments',
            projectPath: TEST_PROJECT,
            branch: TEST_BRANCH,
        })

        if (MODE === 'mock') {
            const branchesCalls = axios.get.mock.calls.filter(([url]) => url.includes('/repository/branches'))
            expect(branchesCalls).toHaveLength(0)
        }
    })
})

// The export response may report which branch the server actually ran against
// (forward-compatible: serve.py doesn't send `branch` yet). unfurlServerGet
// records it as the project's current_branch — but only when the request didn't
// pin a branch — and the next branchless export resolves and sends it.
// Mock-only until live servers send the field.
const describeCurrentBranch = MODE === 'mock' ? describe : describe.skip
describeCurrentBranch('current_branch is recorded from branchless export responses', () => {
    test('branchless export records current_branch and the next export reuses it', async () => {
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(
                {data: {...mockExportResponse('commit-A').data, branch: 'serve-branch'}})
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT})

        expect(getProjectCurrentBranch(encodeURIComponent(TEST_PROJECT))).toBe('serve-branch')
        // the latest_commit writeback is keyed by the response branch
        expect(getLastCommit(TEST_PROJECT, 'serve-branch')?.commit).toBe('commit-A')

        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT})

        const [lastExportUrl] = axios.get.mock.calls[axios.get.mock.calls.length - 1]
        expect(lastExportUrl).toContain('branch=serve-branch')
        expect(lastExportUrl).toContain('latest_commit=commit-A')
    })

    test('the "(MISSING)" version sentinel is treated as an inferred branch', async () => {
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(
                {data: {...mockExportResponse('commit-A').data, branch: 'serve-branch'}})
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        await unfurlServerExport({format: 'blueprint', projectPath: TEST_PROJECT, branch: '(MISSING)'})

        // the sentinel is passed through to the server, but counts as inferred
        const [exportUrl] = axios.get.mock.calls[0]
        expect(exportUrl).toContain('branch=(MISSING)')
        expect(getProjectCurrentBranch(encodeURIComponent(TEST_PROJECT))).toBe('serve-branch')
        // the latest_commit writeback is keyed by the response branch, never the sentinel
        expect(getLastCommit(TEST_PROJECT, 'serve-branch')?.commit).toBe('commit-A')
        expect(getLastCommit(TEST_PROJECT, '(MISSING)')).toBeUndefined()
    })

    test('a caller-resolved branch records current_branch by default', async () => {
        // store actions (fetchDeployment, fetchProjectEnvironments) resolve the
        // branch themselves before exporting; setCurrentBranch defaults to true
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(mockExportResponse('commit-A'))
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})

        expect(getProjectCurrentBranch(encodeURIComponent(TEST_PROJECT))).toBe(TEST_BRANCH)
    })

    test('a response default_branch is recorded regardless of how the branch was requested', async () => {
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(
                {data: {...mockExportResponse('commit-A').data, default_branch: 'trunk'}})
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        // route-pinned branch — current_branch stays unset, default_branch is recorded anyway
        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH, setCurrentBranch: false})

        expect(getProjectDefaultBranch(encodeURIComponent(TEST_PROJECT))).toBe('trunk')
        expect(getProjectCurrentBranch(encodeURIComponent(TEST_PROJECT))).toBeUndefined()
    })

    test('a route-pinned branch (setCurrentBranch: false) never records current_branch', async () => {
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(
                {data: {...mockExportResponse('commit-A').data, branch: 'other-branch'}})
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH, setCurrentBranch: false})

        expect(getProjectCurrentBranch(encodeURIComponent(TEST_PROJECT))).toBeUndefined()
        // the writeback still keys off the response-reported branch
        expect(getLastCommit(TEST_PROJECT, 'other-branch')?.commit).toBe('commit-A')
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)).toBeUndefined()
    })
})

describe('unfurlServerUpdate advances sessionStorage to the new commit', () => {
    test('export → update writes the post-commit SHA to sessionStorage', async () => {
        if (MODE === 'mock') {
            axios.get.mockImplementation((url) => {
                if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
                if (url.includes('/export'))             return Promise.resolve(mockExportResponse())
                return Promise.reject(new Error(`unexpected GET: ${url}`))
            })
            axios.post.mockImplementation((url) => {
                if (url.includes('/' + TEST_METHOD)) {
                    return Promise.resolve({data: {commit: 'commit-B', queueid: 1, when: '2026-05-14T00:01:00.000Z'}})
                }
                return Promise.reject(new Error(`unexpected POST: ${url}`))
            })
        }

        await unfurlServerExport({
            format: 'environments',
            projectPath: TEST_PROJECT,
            branch: TEST_BRANCH,
        })
        const before = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(before?.commit).toBeTruthy()

        await unfurlServerUpdate({
            method: TEST_METHOD,
            projectPath: TEST_PROJECT,
            branch: TEST_BRANCH,
            patch: TEST_PATCH,
            commitMessage: 'test commit from unfurl-server.test.js',
        })

        const after = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(after?.commit).toBeTruthy()
        // The rust proxy queues updates asynchronously: the response carries the
        // same commit + a higher queueid until the work completes. So "the update
        // was accepted" means either commit advanced (sync) or queueid increased.
        const stateAdvanced = after.commit !== before.commit
            || (after.queueid || 0) > (before.queueid || 0)
        expect(stateAdvanced).toBe(true)
        if (MODE === 'mock') expect(after.commit).toBe('commit-B')

        if (MODE === 'mock') {
            const updateCall = axios.post.mock.calls.find(([url]) => url.includes('/' + TEST_METHOD))
            expect(updateCall).toBeTruthy()
            const body = updateCall[1]
            expect(body.latest_commit).toBe(before.commit)
            expect(body.branch).toBe(TEST_BRANCH)
        }
    })
})

describe('unfurlServerUpdate 409 conflict clears sessionStorage', () => {
    test('on 409, sessionStorage for that branch is cleared', async () => {
        // Pre-seed so the function has a commit to send and a key to clear.
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'stale-sha', queueid: 0, when: '2026-05-14T00:00:00.000Z'})
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)?.commit).toBe('stale-sha')

        if (MODE === 'mock') {
            axios.post.mockImplementation((url) => {
                if (url.includes('/' + TEST_METHOD)) {
                    return Promise.reject({response: {status: 409, data: {error: 'stale latest_commit'}}})
                }
                return Promise.reject(new Error(`unexpected POST: ${url}`))
            })
        }
        // In live modes, the stale 'stale-sha' is what we just seeded; passing
        // sync:true omits queueid so the server enforces the optimistic lock
        // synchronously (in gui mode the rust proxy would otherwise queue the
        // patch and return a queueid without checking latest_commit).

        await expect(unfurlServerUpdate({
            method: TEST_METHOD,
            projectPath: TEST_PROJECT,
            branch: TEST_BRANCH,
            patch: TEST_PATCH,
            commitMessage: 'forced conflict from unfurl-server.test.js',
            sync: true,
        })).rejects.toBeDefined()

        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)).toBeFalsy()
    })
})

// Mock-only: no live backend answers WRITE_DISCARDED yet.
const describeWriteDiscarded = MODE === 'mock' ? describe : describe.skip
describeWriteDiscarded('a read whose queued write was discarded', () => {
    test('keeps the commit, drops the queueid, and reports what the server said', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 7, when: '2026-05-14T00:00:00.000Z'})

        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) {
                return Promise.reject({response: {status: 409, data: {
                    code: 'WRITE_DISCARDED',
                    message: 'a queued write against this commit was discarded: backend returned 500',
                    latest_commit: 'commit-A',
                    queueid: 7,
                }}})
            }
            if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        // the rejection is axios-shaped (a plain object), so match the message
        // rather than using toThrow, which requires an Error instance
        await expect(unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH}))
            .rejects.toMatchObject({message: expect.stringContaining('discarded')})

        // the commit survives -- the backend rolled the batch back to it, so it
        // is still current; only the queueid named a revision that never existed
        const stored = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(stored?.commit).toBe('commit-A')
        expect(stored?.queueid).toBe(0)
    })
})

// A write based on a commit another writer has since moved past -- here a
// deploy job committing to the dashboard while a draft is being edited. Both
// writes change unfurl.yaml, so it is a real conflict: the client has to hear
// about it, synchronously as a 409 or, for a queued write, when it awaits the
// write; never as a write that silently went nowhere.
const describeLive = MODE === 'mock' ? describe.skip : describe
describeLive('a write against a commit another writer moved past', () => {
    test('is reported to the client, not lost', async () => {
        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})
        const stale = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(stale?.commit).toBeTruthy()

        // the other writer
        await unfurlServerUpdate({
            method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH,
            patch: makeTestPatch(), commitMessage: 'the other writer, from unfurl-server.test.js', sync: true,
        })
        await letQueueDrain()

        // this client still believes the branch is where it read it
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: stale.commit, queueid: 0, when: stale.when})
        const write = (async () => {
            await unfurlServerUpdate({
                method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH,
                patch: makeTestPatch(), commitMessage: 'the stale writer, from unfurl-server.test.js',
            })
            await awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH)
        })()
        await expect(write).rejects.toBeDefined()
    })
})

// Issue A of unfurl-server.property.test.js, against the real proxy. A 409 on a
// write cleared the stored commit and queueid, so a write of this tab still in
// the queue was forgotten: awaitQueuedWrite returned null at once, and a deploy
// could start before that save landed.
describeLive('a write answered 409 while an earlier one is still queued', () => {
    test('awaitQueuedWrite still waits for the earlier write', async () => {
        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})
        const write1 = makeTestPatch()
        await unfurlServerUpdate({
            method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH,
            patch: write1, commitMessage: 'the earlier write, from unfurl-server.test.js',
        })
        const ours = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(ours?.queueid).toBeGreaterThan(0)

        // another tab queues on the same base with the queueid it knows, which
        // moves the key past ours (this tab's storage stands in for the other's)
        await unfurlServerUpdate({
            method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH,
            patch: makeTestPatch(), commitMessage: 'the other tab, from unfurl-server.test.js',
        })
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: ours.commit, queueid: ours.queueid, when: ours.when})

        // our next write is behind the key: refused
        await expect(unfurlServerUpdate({
            method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH,
            patch: makeTestPatch(), commitMessage: 'the refused write, from unfurl-server.test.js',
        })).rejects.toMatchObject({response: {status: 409}})

        const landed = await awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH)
        expect(landed).toBeTruthy()
        const data = await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})
        expect(Object.keys(data?.DeploymentEnvironment || {})).toContain(write1[0].name)
    })
})

// The read that learns of the discard is often not the one that depends on
// it -- a page refresh, say, while the deploy waits for its save. The deploy
// must still hear that the save was lost, not go ahead as though it landed.
describeWriteDiscarded('a discard noticed by another read', () => {
    test('fails the next awaitQueuedWrite once, with the server\'s reason', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 7, when: '2026-05-14T00:00:00.000Z'})
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) {
                return Promise.reject({response: {status: 409, data: {
                    code: 'WRITE_DISCARDED', message: 'Repository at wrong revision', latest_commit: 'commit-A', queueid: 7,
                }}})
            }
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })
        await expect(unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH}))
            .rejects.toBeDefined()

        // a routine read in between must not erase it
        axios.get.mockImplementation(() => Promise.resolve(mockExportResponse('commit-A')))
        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})

        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH)).rejects.toThrow('not saved: Repository at wrong revision')
        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH)).resolves.toBeNull()
    })

    test('is cleared by a later write that gets through', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 0, discarded: 'lost'})
        axios.post.mockResolvedValue({data: {commit: 'commit-B', when: '2026-05-14T00:01:00.000Z'}})
        await unfurlServerUpdate({method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH, patch: TEST_PATCH, commitMessage: 'redone'})
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH).discarded).toBeUndefined()
        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH)).resolves.toBeNull()
    })
})

describe('back-to-back unfurlServerUpdate sends the prior response commit as latest_commit', () => {
    test('second update sees the first update\'s post-commit SHA', async () => {
        if (MODE === 'mock') {
            axios.get.mockImplementation((url) => {
                if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
                if (url.includes('/export'))             return Promise.resolve(mockExportResponse())
                return Promise.reject(new Error(`unexpected GET: ${url}`))
            })
            let updateCount = 0
            axios.post.mockImplementation((url) => {
                if (url.includes('/' + TEST_METHOD)) {
                    updateCount += 1
                    const commit = `commit-update-${updateCount}`
                    return Promise.resolve({data: {commit, queueid: updateCount, when: '2026-05-14T00:00:00.000Z'}})
                }
                return Promise.reject(new Error(`unexpected POST: ${url}`))
            })
        }

        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})
        // Distinct patches so the second update isn't a no-op against the live server
        // (e.g. adding an environment that already exists from the first call).
        await unfurlServerUpdate({method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH, patch: makeTestPatch(), commitMessage: 'first'})
        const afterFirst = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(afterFirst?.commit).toBeTruthy()

        // No wait needed: the second POST sends the bumped queueid from
        // the first response, so the rust proxy's inc_queueid takes the
        // queueid-bump path (not the sync-write "pending batch" rejection).
        await unfurlServerUpdate({method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH, patch: makeTestPatch(), commitMessage: 'second'})

        if (MODE === 'mock') {
            const updateCalls = axios.post.mock.calls.filter(([url]) => url.includes('/' + TEST_METHOD))
            expect(updateCalls).toHaveLength(2)
            expect(updateCalls[1][1].latest_commit).toBe(afterFirst.commit)
        }

        const afterSecond = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(afterSecond?.commit).toBeTruthy()
        // Same async-vs-sync distinction as the prior describe block.
        const stateAdvanced = afterSecond.commit !== afterFirst.commit
            || (afterSecond.queueid || 0) > (afterFirst.queueid || 0)
        expect(stateAdvanced).toBe(true)
    })
})

describe('unfurlServerExport seeds sessionStorage from response.latest_commit and clears queueid', () => {
    test('export after a queued update advances the commit and resets queueid to 0', async () => {
        if (MODE === 'mock') {
            axios.get.mockImplementation((url) => {
                if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
                if (url.includes('/export')) {
                    // Mimic the server returning latest_commit on a successful export.
                    return Promise.resolve({data: {...mockExportResponse().data, latest_commit: 'commit-C'}})
                }
                return Promise.reject(new Error(`unexpected GET: ${url}`))
            })
            axios.post.mockImplementation((url) => {
                if (url.includes('/' + TEST_METHOD)) {
                    // queued response: new commit recorded, queueid > 0
                    return Promise.resolve({data: {commit: 'commit-B', queueid: 5, when: '2026-05-14T00:01:00.000Z'}})
                }
                return Promise.reject(new Error(`unexpected POST: ${url}`))
            })
        }

        // Seed sessionStorage with the branch HEAD so unfurlServerUpdate has a
        // latest_commit to send. The export also loads the project state server-side
        // so the update has data to patch against. Use the environments format
        // since the default patch updates an environment.
        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})

        await unfurlServerUpdate({
            method: TEST_METHOD,
            projectPath: TEST_PROJECT,
            branch: TEST_BRANCH,
            patch: makeTestPatch(),
            commitMessage: 'queued update for queueid-reset test',
        })

        const afterUpdate = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(afterUpdate?.commit).toBeTruthy()
        if (MODE === 'mock') expect(afterUpdate.queueid).toBe(5)
        // Sanity: the queued update bumped queueid; we'll assert the
        // export below clears it.
        expect((afterUpdate.queueid || 0) > 0).toBe(true)
        const queuedAgainstCommit = afterUpdate.commit

        // Export with queueid > 0: the rust proxy flushes the pending
        // batch, waits for the Python backend's batch_patch to commit,
        // and serves the export against the new HEAD. That exercises:
        //   - rust reading the queue key under CACHE_KEY_PREFIX (matches
        //     Python's writer) — without that we'd never see new_commit
        //   - Python's _update_queue_key writing a plain-utf8 value via
        //     raw redis (not a pickle blob the rust Lua can't parse)
        //   - Python's batch_patch picking the parent-aware fresh
        //     LocalEnv so the recorded new_commit is the parent repo's
        //     post-patch HEAD (not the cached ensemble-subrepo HEAD)
        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})

        const afterExport = getLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(afterExport?.commit).toBeTruthy()
        expect(afterExport.queueid || 0).toBe(0)
        // Most important: the export reported a commit *different* from
        // what we sent — i.e. the worker's drain reached the client via
        // the queue-key round-trip. If any link in that chain is
        // broken (wrong repo, wrong cache prefix, pickled value), this
        // assertion fails because the new commit never gets propagated.
        expect(afterExport.commit).not.toBe(queuedAgainstCommit)
        if (MODE === 'mock') expect(afterExport.commit).toBe('commit-C')
    })
})

// gui mode doesn't implement the GitLab branch-create endpoint, so the
// createBranch round-trip can only be exercised in mock and cloud modes.
const describeCreateBranch = MODE === 'gui' ? describe.skip : describe
describeCreateBranch('createBranch seeds sessionStorage so a subsequent unfurlServerUpdate uses it', () => {
    test('createBranch → update reads the seed and advances sessionStorage', async () => {
        const newBranch = `test-claude-${Date.now()}`

        if (MODE === 'mock') {
            axios.get.mockImplementation((url) => {
                // getOrFetchDefaultBranch falls back to fetchBranches; serve a default for the ref.
                if (url.match(/\/repository\/branches\/?$/) || url.includes('/repository/branches?')) {
                    return Promise.resolve(mockBranchesResponse('seed-sha'))
                }
                return Promise.reject(new Error(`unexpected GET: ${url}`))
            })
            axios.post.mockImplementation((url) => {
                if (url.includes('/repository/branches')) {
                    return Promise.resolve({status: 201, data: {name: newBranch, commit: {id: 'seed-sha'}}})
                }
                if (url.includes('/' + TEST_METHOD)) {
                    return Promise.resolve({data: {commit: 'post-update-sha', queueid: 1, when: '2026-05-14T00:00:00.000Z'}})
                }
                return Promise.reject(new Error(`unexpected POST: ${url}`))
            })
        }

        // Note: createBranch takes the *encoded* projectId form (callers historically
        // encode before passing); the seed is decoded back inside before the
        // setLastCommit call so unfurlServerUpdate (which uses unencoded keys) finds it.
        await createBranch(encodeURIComponent(TEST_PROJECT), newBranch)

        const seeded = getLastCommit(TEST_PROJECT, newBranch)
        expect(seeded?.commit).toBeTruthy()
        if (MODE === 'mock') expect(seeded.commit).toBe('seed-sha')

        await unfurlServerUpdate({
            method: TEST_METHOD,
            projectPath: TEST_PROJECT,
            branch: newBranch,
            patch: TEST_PATCH,
            commitMessage: 'after createBranch seed',
        })

        if (MODE === 'mock') {
            const updateCall = axios.post.mock.calls.find(([url]) => url.includes('/' + TEST_METHOD))
            expect(updateCall[1].latest_commit).toBe(seeded.commit)
        }

        const after = getLastCommit(TEST_PROJECT, newBranch)
        expect(after?.commit).toBeTruthy()
        expect(after.commit).not.toBe(seeded.commit)
    })
})

describe('fetchLastCommit short-circuits on a non-zero queueid', () => {
    test('returns the cached commit without hitting the network', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'queued-sha', queueid: 7, when: '2026-05-14T00:00:00.000Z'})

        if (MODE === 'mock') {
            axios.get.mockImplementation((url) => Promise.reject(new Error(`unexpected GET (should have short-circuited): ${url}`)))
        }

        const [commit, branch, queueid] = await fetchLastCommit(TEST_PROJECT, TEST_BRANCH)
        expect(commit).toBeTruthy()
        expect(branch).toBe(TEST_BRANCH)
        expect(queueid).toBe(7)

        if (MODE === 'mock') {
            expect(commit).toBe('queued-sha')
            expect(axios.get).not.toHaveBeenCalled()
        }
    })
})

/*
 * Mock-only: this asserts ordering against a proxy that answers 503 while the
 * batch is draining, which a live backend will not reproduce on demand.
 */
const describeAwaitQueued = MODE === 'mock' ? describe : describe.skip
describeAwaitQueued('awaitQueuedWrite holds until the queued write commits', () => {
    test('returns immediately, without a request, when nothing is queued', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 0, when: '2026-05-14T00:00:00.000Z'})
        axios.get.mockImplementation((url) => Promise.reject(new Error(`should not have been called: ${url}`)))

        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH)).resolves.toBeNull()
        expect(axios.get).not.toHaveBeenCalled()
    })

    test('retries while the proxy answers 503 and resolves with the committed sha', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 7, when: '2026-05-14T00:00:00.000Z'})

        let exportCalls = 0
        axios.get.mockImplementation((url) => {
            if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
            if (url.includes('/export')) {
                exportCalls++
                // the batch has not drained yet -- check_export_queue reports Retry
                if (exportCalls < 3) {
                    return Promise.reject({response: {status: 503, headers: {'retry-after': '0'}, data: {}}})
                }
                return Promise.resolve({data: {...mockExportResponse().data, latest_commit: 'commit-B'}})
            }
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH, {intervalMs: 0})).resolves.toBe('commit-B')
        expect(exportCalls).toBe(3)
        // the commit advanced and the queueid is spent, so a second wait is a no-op
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH).queueid || 0).toBe(0)
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH).commit).toBe('commit-B')
    })

    test('reports a write the server left uncommitted in a dirty working copy', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 7, when: '2026-05-14T00:00:00.000Z'})

        axios.get.mockImplementation((url) => {
            if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
            // the batch answered 200 and the queueid resolved; only the
            // export's -dirty says the write never reached a commit
            return Promise.resolve({data: {...mockExportResponse().data, latest_commit: 'commit-A-dirty'}})
        })

        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH, {intervalMs: 0}))
            .rejects.toThrow('committed nothing')
    })

    test('resolves when a write changed nothing, so the commit did not move', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 7, when: '2026-05-14T00:00:00.000Z'})

        axios.get.mockImplementation((url) => {
            if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
            return Promise.resolve({data: {...mockExportResponse().data, latest_commit: 'commit-A'}})
        })

        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH, {intervalMs: 0})).resolves.toBe('commit-A')
    })

    test('gives up at the deadline rather than waiting forever', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 7, when: '2026-05-14T00:00:00.000Z'})
        axios.get.mockImplementation((url) => {
            if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
            return Promise.reject({response: {status: 503, headers: {}, data: {}}})
        })

        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH, {timeoutMs: 0, intervalMs: 0}))
            .rejects.toMatchObject({response: {status: 503}})
    })

    test('does not swallow a discarded write', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 7, when: '2026-05-14T00:00:00.000Z'})
        axios.get.mockImplementation((url) => {
            if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
            return Promise.reject({response: {status: 409, data: {
                code: 'WRITE_DISCARDED', message: 'the queued write was discarded',
            }}})
        })

        await expect(awaitQueuedWrite(TEST_PROJECT, TEST_BRANCH, {intervalMs: 0}))
            .rejects.toMatchObject({message: expect.stringContaining('discarded')})
    })
})

/*
 * Mock-only: reproduces the two-step failure Adam hit creating an Azure
 * environment -- a "stale queueid" 409, then a TypeError on the next attempt.
 */
const describeQueueidConflict = MODE === 'mock' ? describe : describe.skip
describeQueueidConflict('a queueid conflict clears the stored commit', () => {
    test('clears it rather than resetting the queueid, which cannot win', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 4, when: '2026-05-14T00:00:00.000Z'})

        axios.get.mockImplementation((url) => {
            if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse('commit-A'))
            return Promise.resolve(mockExportResponse())
        })
        axios.post.mockImplementation(() => Promise.reject({response: {status: 409, data: {
            code: 'CONFLICT', message: 'stale queueid',
        }}}))

        await expect(unfurlServerUpdate({
            method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH,
            patch: makeTestPatch(), commitMessage: 'conflicting write',
        })).rejects.toMatchObject({message: expect.stringContaining('stale queueid')})

        /*
         * Cleared outright. Keeping the commit and resetting queueid to 0 looks
         * kinder and is worse: INC_QUEUEID_SCRIPT fails anything whose queueid
         * is below the key's current value (`if last_queueid > queueid then
         * return "error"`), so 0 loses against an advanced key every time and
         * the caller loops. Only a fresh export can supply a pair the server
         * accepts.
         */
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)).toBeFalsy()
    })

    test('an empty store gives the stated error, not a TypeError', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, undefined)
        await expect(unfurlServerUpdate({
            method: TEST_METHOD, projectPath: TEST_PROJECT, branch: TEST_BRANCH,
            patch: makeTestPatch(), commitMessage: 'no stored commit',
        })).rejects.toThrow('no commit found for update')
    })
})

/*
 * The window beginWrite/endWrite exist for: the server moves the counter when
 * the POST arrives, and our queueid reaches storage a round trip later, with
 * the watch on the previous queueid open throughout. Only a response we hold
 * open keeps that window still long enough to assert on -- so this is
 * mock-only, and without it nothing checks that unfurlServerUpdate brackets
 * its POST at all. The unit tests for the guard drive beginWrite by hand and
 * would all pass with the bracketing deleted.
 */
const itMock = MODE === 'mock' ? it : it.skip

itMock('suppresses a supersession raised by its own write in flight', async () => {
    setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 1})

    let release
    axios.post.mockImplementation(() => new Promise(resolve => {
        release = () => resolve({status: 200, data: {queueid: 2}})
    }))

    const stale = []
    setStaleHandler(payload => stale.push(payload))

    const pending = unfurlServerUpdate({
        method: 'update_environment', projectPath: TEST_PROJECT, branch: TEST_BRANCH,
        patch: [], commitMessage: 'in flight',
    })
    for (let i = 0; i < 100 && !release; i++) await new Promise(r => setTimeout(r, 0))
    expect(release).toBeDefined()

    // the counter has already moved; our queueid has not landed
    const frame = {
        status: 'superseded', branch: TEST_BRANCH,
        latest_commit: 'commit-A', queueid: 1, observed: 2,
    }
    expect(applyEvent(TEST_PROJECT, frame)).toBe(false)

    release()
    await pending

    // landed -- and the same counter is now plainly our own
    expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)).toMatchObject({queueid: 2})
    expect(applyEvent(TEST_PROJECT, {...frame, queueid: 2, observed: 2})).toBe(false)
    // while a higher one is somebody else's
    expect(applyEvent(TEST_PROJECT, {...frame, queueid: 2, observed: 3})).toBe(true)

    expect(stale).toEqual([])
    setStaleHandler(null)
})

/*
 * A reload does not clear sessionStorage -- only closing the tab does -- so a
 * frozen branch survives one. What unfreezes it is the export the page makes
 * on boot: it sends the stale commit and queueid, the proxy redirects it to
 * whatever the batch produced, and the writeback here is a *fresh* object, so
 * `stale` is dropped rather than carried forward.
 *
 * That is the whole recovery, and it is one word wide: spread the previous
 * entry at that writeback instead of replacing it and a frozen tab can never
 * recover, because the flag it is waiting to lose is the one being preserved.
 */
itMock('an export clears a frozen branch, which is how a reload recovers', async () => {
    setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'commit-A', queueid: 1, stale: true})
    expect(getLastCommit(TEST_PROJECT, TEST_BRANCH).stale).toBe(true)

    axios.get.mockImplementation((url) => {
        if (url.includes('/export')) {
            return Promise.resolve({
                status: 200,
                data: {latest_commit: 'commit-B', branch: TEST_BRANCH, ResourceType: {}},
            })
        }
        return Promise.resolve(mockBranchesResponse())
    })

    await unfurlServerExport({projectPath: TEST_PROJECT, branch: TEST_BRANCH, format: 'environments'})

    // advanced, and unfrozen -- the commit arrived with the content, which is
    // the only condition under which advancing it is safe
    expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)).toMatchObject({commit: 'commit-B'})
    expect(getLastCommit(TEST_PROJECT, TEST_BRANCH).stale).toBeUndefined()
})

/*
 * The probe rides along with the branch fetch, not with every read. Two
 * reasons, and the second is the one users feel: the queue answer is joined to
 * the commit `/branches` reports, so pairing a live one with a cached one says
 * nothing -- and a standalone server started without CACHE_REDIS_URL runs no
 * rust proxy at all, so every read would otherwise pay a round trip for an
 * answer that is empty by construction.
 */
itMock('asks the queue on every read, with the branch list cached or not', async () => {
    // its own project: the branches cache is module-level and keyed by project,
    // so a shared one is already warm from whatever ran before
    const PROBE_PROJECT = 'fixtures/probe-project'
    setLastCommit(PROBE_PROJECT, TEST_BRANCH, undefined)

    const queueCalls = []
    axios.get.mockImplementation((url) => {
        if (url.includes('/queue_state')) {
            queueCalls.push(url)
            // what Python answers with no queue behind it: truthful, not a stub
            return Promise.resolve({status: 200, data: {branch: TEST_BRANCH, commits: {}}})
        }
        if (url.includes('/repository/branches')) return Promise.resolve(mockBranchesResponse())
        return Promise.resolve({status: 200, data: {}})
    })

    await fetchLastCommit(PROBE_PROJECT, TEST_BRANCH)
    expect(queueCalls).toHaveLength(1)

    // asked again with the branch list cached: a cached list is older still, and the queue is what corrects it
    setLastCommit(PROBE_PROJECT, TEST_BRANCH, undefined)
    await fetchLastCommit(PROBE_PROJECT, TEST_BRANCH)
    expect(queueCalls).toHaveLength(2)
})

// A draft's deploy refused as stale asks for the branch's head to decide whether to resend. Pinned to the commit
// the page last saw, as every other export is, the answer was always that commit, and the resend never fired.
const describeRefresh = MODE === 'mock' ? describe : describe.skip
describeRefresh('refreshLatestCommit', () => {
    test("asks for the branch's head, not the commit the page last saw", async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'page-base', queueid: 0, when: '2026-12-10T00:00:00.000Z'})
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(mockExportResponse('branch-head'))
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        expect(await refreshLatestCommit(TEST_PROJECT, TEST_BRANCH)).toBe('branch-head')
        const [url] = axios.get.mock.calls[axios.get.mock.calls.length - 1]
        expect(url).not.toContain('latest_commit=page-base')
    })
})

// A read that did not wait for this tab's queued write answers from before it; recording that answer dropped the
// queueid, so the next page load asked for the old commit with queueid=0 and the server served the state without the
// write (staging, 2026-12-10: an environment created and then reported missing, a deploy refused as stale)
describeRefresh('an export that did not wait for a queued write', () => {
    test('keeps the queueid it did not wait for', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'base', queueid: 4, when: '2026-12-10T00:00:00.000Z'})
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(mockExportResponse('base'))
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        await refreshLatestCommit(TEST_PROJECT, TEST_BRANCH)

        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)).toMatchObject({commit: 'base', queueid: 4})
    })

    test('records the commit of a read that waited for it', async () => {
        setLastCommit(TEST_PROJECT, TEST_BRANCH, {commit: 'base', queueid: 4, when: '2026-12-10T00:00:00.000Z'})
        axios.get.mockImplementation((url) => {
            if (url.includes('/export')) return Promise.resolve(mockExportResponse('after-write'))
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })

        await unfurlServerExport({format: 'environments', projectPath: TEST_PROJECT, branch: TEST_BRANCH})

        const [url] = axios.get.mock.calls[axios.get.mock.calls.length - 1]
        expect(url).toContain('queueid=4')
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)?.commit).toBe('after-write')
        expect(getLastCommit(TEST_PROJECT, TEST_BRANCH)?.queueid || 0).toBe(0)
    })
})


// /types shares the export's pinning (unfurlServerGet's `pin`): naming the commit
// the tab last saw lets the server mark the response cacheable for a day, where an
// unpinned URL revalidated on every page load (issue #546). Types never wait on a
// queued dashboard write, so they send no queueid.
const describeTypesPin = MODE === 'mock' ? describe : describe.skip
describeTypesPin('a /types read', () => {
    let projectSeq = 0
    function typesProject() {
        // unfurlServerGetTypes keeps one answer per project for the page's life
        return `types-pin/project-${++projectSeq}`
    }
    function mockTypes() {
        axios.get.mockImplementation((url) => {
            if (/\/types\?/.test(url)) return Promise.resolve(mockExportResponse('types-head'))
            if (url.includes('/api/v4/projects/')) return Promise.resolve({data: {visibility: 'private'}})
            return Promise.reject(new Error(`unexpected GET: ${url}`))
        })
    }
    const typesUrl = () => axios.get.mock.calls.map(([url]) => url).find(url => /\/types\?/.test(url))

    test('names the commit this tab last saw for the repository, without a queueid', async () => {
        const project = typesProject()
        setLastCommit(project, TEST_BRANCH, {commit: 'seen-before', queueid: 3, when: '2026-12-11T00:00:00.000Z'})
        mockTypes()

        await unfurlServerGetTypes({projectPath: project, branch: TEST_BRANCH, file: 'ensemble-template.yaml'})

        expect(typesUrl()).toContain('latest_commit=seen-before')
        expect(typesUrl()).not.toContain('queueid=')
    })

    test('uses the branch the server last reported when the repository names none', async () => {
        const project = typesProject()
        setProjectCurrentBranch(encodeURIComponent(project), TEST_BRANCH)
        setLastCommit(project, TEST_BRANCH, {commit: 'seen-before', queueid: 0, when: '2026-12-11T00:00:00.000Z'})
        mockTypes()

        await unfurlServerGetTypes({projectPath: project, branch: '', file: 'ensemble-template.yaml'})

        expect(typesUrl()).toContain(`branch=${TEST_BRANCH}`)
        expect(typesUrl()).toContain('latest_commit=seen-before')
    })

    test("a branch the repository names doesn't become the project's current one", async () => {
        const project = typesProject()
        setProjectCurrentBranch(encodeURIComponent(project), 'other')
        mockTypes()

        await unfurlServerGetTypes({projectPath: project, branch: TEST_BRANCH})

        expect(getProjectCurrentBranch(encodeURIComponent(project))).toBe('other')
    })

    test('forgets a remembered branch the server refuses', async () => {
        const project = typesProject()
        setProjectCurrentBranch(encodeURIComponent(project), 'deleted')
        axios.get.mockImplementation(() => Promise.reject(new Error('no such branch')))

        await expect(unfurlServerGetTypes({projectPath: project})).rejects.toThrow('no such branch')

        expect(getProjectCurrentBranch(encodeURIComponent(project))).toBeUndefined()
    })

    test('names no commit when the tab has none for it', async () => {
        const project = typesProject()
        mockTypes()

        await unfurlServerGetTypes({projectPath: project, branch: TEST_BRANCH, file: 'ensemble-template.yaml'})

        expect(typesUrl()).not.toContain('latest_commit=')
    })
})

// The one rule every read's pin goes through (unfurlServerGet): exports, /types,
// and anything else that names the commit this tab last saw.
describe('pinParams', () => {
    const PROJECT = 'pin-params/project'
    afterEach(() => {
        delete localStorage['unfurl_gui:unfurl-server-url']
        delete localStorage['unfurl_gui:always-send-latest-commit']
    })

    test('names the stored commit, and its queueid only when asked to', () => {
        setLastCommit(PROJECT, 'main', {commit: 'seen', queueid: 3, when: '2026-12-11T00:00:00.000Z'})
        expect(pinParams(PROJECT, 'main', 'stored', true)).toEqual({params: ['latest_commit=seen', 'queueid=3'], sentQueueid: 3})
        expect(pinParams(PROJECT, 'main', 'stored', false)).toEqual({params: ['latest_commit=seen'], sentQueueid: 0})
    })

    test("names nothing for 'none', and no commit from another branch's tuple", () => {
        setLastCommit(PROJECT, 'main', {commit: 'seen', queueid: 3, when: '2026-12-11T00:00:00.000Z'})
        expect(pinParams(PROJECT, 'main', 'none', true)).toEqual({params: ['queueid=0'], sentQueueid: 0})
        expect(pinParams(PROJECT, 'main', ['other-commit', 'other-branch', 2], true).params).toEqual(['queueid=2'])
        expect(pinParams(PROJECT, 'main', ['caller-commit', 'main', 0], false).params).toEqual(['latest_commit=caller-commit'])
    })

    test("names no commit when a developer points the page at their own server, unless told to", () => {
        setLastCommit(PROJECT, 'main', {commit: 'seen', queueid: 0, when: '2026-12-11T00:00:00.000Z'})
        localStorage['unfurl_gui:unfurl-server-url'] = 'http://localhost:5001'
        expect(pinParams(PROJECT, 'main', 'stored', false).params).toEqual([])
        localStorage['unfurl_gui:always-send-latest-commit'] = 'true'
        expect(pinParams(PROJECT, 'main', 'stored', false).params).toEqual(['latest_commit=seen'])
    })
})
