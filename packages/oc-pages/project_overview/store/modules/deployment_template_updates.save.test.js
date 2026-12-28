// Saving: what a failure on either side of the write leaves behind.
import Vuex from 'vuex'
import {declareAvailableProviders} from 'oc_vue_shared/client_utils/environments'
import {unfurlServerUpdate, refreshLatestCommit, awaitQueuedWrite} from 'oc_vue_shared/client_utils/unfurl-server'
import {patchEnv} from 'oc_vue_shared/client_utils/envvars'
import {fetchProjectInfo, getLastCommit, fetchChangedPaths} from 'oc_vue_shared/client_utils/projects'
import store from './deployment_template_updates'

jest.mock('oc_vue_shared/client_utils/environments', () => ({declareAvailableProviders: jest.fn()}))
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({unfurlServerUpdate: jest.fn(), refreshLatestCommit: jest.fn(), awaitQueuedWrite: jest.fn()}))
jest.mock('oc_vue_shared/client_utils/envvars', () => ({patchEnv: jest.fn()}))
jest.mock('oc_vue_shared/client_utils/projects', () => ({
    fetchProjectInfo: jest.fn(),
    getOrFetchCurrentBranch: jest.fn(),
    createBranch: jest.fn(),
    getLastCommit: jest.fn(),
    fetchChangedPaths: jest.fn(),
}))

const {sendUpdateSubrequests, commitPreparedMutations} = store.actions

// jest.config resets mock implementations before each test
beforeEach(() => {
    window.gon = {}
    patchEnv.mockResolvedValue(null)
    fetchProjectInfo.mockResolvedValue({id: 7})
    unfurlServerUpdate.mockResolvedValue({commit: 'abc'})
})

describe('saving an environment', () => {
    const context = () => ({
        state: {
            updateType: 'environment', env: {}, environmentScope: 'prod', projectPath: 'org/dash',
            committedNames: [], commitBranch: 'main', commitMessage: 'Update prod',
        },
        getters: {
            getPatches: {DeploymentEnvironment: {prod: {
                connections: {primary_provider: {name: 'primary_provider', type: 'unfurl.relationships.ConnectsTo.AWSAccount'}},
            }}},
            isCommittedName: () => true,
        },
        rootState: {},
        rootGetters: {lookupVariableByEnvironment: () => null},
        commit: jest.fn(),
    })

    it('records the providers alongside the write', async () => {
        declareAvailableProviders.mockResolvedValue()
        const ctx = context()

        await sendUpdateSubrequests(ctx)

        expect(unfurlServerUpdate).toHaveBeenCalledWith(expect.objectContaining({method: 'update_environment', branch: 'main'}))
        expect(declareAvailableProviders).toHaveBeenCalledWith('org/dash', 'prod', ['unfurl.relationships.ConnectsTo.AWSAccount'])
        expect(ctx.commit).not.toHaveBeenCalledWith('createError', expect.anything(), expect.anything())
    })

    it('remembers an environment GitLab had no record of', async () => {
        declareAvailableProviders.mockResolvedValue(true)
        const ctx = context()
        await sendUpdateSubrequests(ctx)
        expect(ctx.commit).toHaveBeenCalledWith('setRecreatedEnvironments', ['prod'])
    })

    // the write has gone through by then, so the save must not fail with it
    it('reports a refused provider record without failing the save', async () => {
        declareAvailableProviders.mockRejectedValue(new Error('403 Forbidden'))
        const ctx = context()

        await sendUpdateSubrequests(ctx)

        expect(unfurlServerUpdate).toHaveBeenCalled()
        expect(ctx.commit).not.toHaveBeenCalledWith('setCommitFailed', true)
        expect(ctx.commit).toHaveBeenCalledWith('createError', expect.objectContaining({
            message: expect.stringContaining('403 Forbidden'),
            severity: 'major',
        }), {root: true})
    })
})

describe('commitPreparedMutations', () => {
    const context = () => ({
        state: {updateType: 'environment', useBaseState: true, preparedMutations: [], accumulator: {}, patches: {}, env: {}},
        getters: {},
        commit: jest.fn(),
        dispatch: jest.fn(),
    })

    it('resets the staged changes once sent', async () => {
        const ctx = context()
        ctx.dispatch.mockResolvedValue('sent')

        await expect(commitPreparedMutations(ctx)).resolves.toBe('sent')

        expect(ctx.commit.mock.calls.map(([name]) => name)).toEqual([
            'setIsCommitting', 'setCommitFailed', 'applyMutations', 'normalizePatches', 'resetStagedChanges', 'setIsCommitting',
        ])
        expect(ctx.commit).toHaveBeenLastCalledWith('setIsCommitting', false)
    })

    // otherwise the page warns on every navigation and refuses a new update path
    it('stops committing when sending fails, keeping the changes to retry', async () => {
        const ctx = context()
        ctx.dispatch.mockRejectedValue(new Error('boom'))

        await expect(commitPreparedMutations(ctx)).rejects.toThrow('boom')

        expect(ctx.commit).toHaveBeenLastCalledWith('setIsCommitting', false)
        expect(ctx.commit).not.toHaveBeenCalledWith('resetStagedChanges', expect.anything())
    })
})

// a failed write used to consume the changes: Save went grey and the edits
// were gone, so the user could not retry
describe('a failed write, with the real store', () => {
    const errors = require('oc_vue_shared/store_modules/errors').default
    const makeStore = () => {
        const store = new Vuex.Store({
            modules: {updates: {...store_module()}, errors},
            getters: {lookupVariableByEnvironment: () => () => null},
        })
        store.commit('setUpdateType', 'environment')
        store.commit('setUpdateObjectProjectPath', 'org/dash')
        store.commit('setEnvironmentScope', 'prod')
        store.commit('setCommitBranch', 'main')
        store.commit('useBaseState', {DeploymentEnvironment: {prod: {name: 'prod', connections: {}}}})
        store.commit('pushPreparedMutation', () => [{typename: 'DeploymentEnvironment', target: 'prod', patch: {name: 'prod', connections: {}, instances: {db: {name: 'db'}}}}])
        return store
    }
    const store_module = () => require('./deployment_template_updates').default

    it('keeps the change to save again, and a retry replaces the error', async () => {
        const store = makeStore()
        unfurlServerUpdate.mockRejectedValueOnce(Object.assign(new Error('Network Error'), {response: undefined}))

        await store.dispatch('commitPreparedMutations')

        expect(store.getters.hasCriticalErrors).toBe(true)
        expect(store.getters.hasPreparedMutations).toBe(true)

        await store.dispatch('commitPreparedMutations')

        expect(store.getters.hasCriticalErrors).toBe(false)
        expect(store.getters.hasPreparedMutations).toBe(false)
        const sent = unfurlServerUpdate.mock.calls.map(([args]) => JSON.stringify(args.patch))
        expect(sent[1]).toBe(sent[0])
    })

    it('waits for the write to commit only when asked', async () => {
        await makeStore().dispatch('commitPreparedMutations')
        expect(awaitQueuedWrite).not.toHaveBeenCalled()

        await makeStore().dispatch('commitPreparedMutations', {waitForCommit: true})
        expect(awaitQueuedWrite).toHaveBeenCalledWith('org/dash', 'main')
    })

    // a delete refused outright (409 at the POST) returned normally, so the environment page reported it deleted and
    // the environment stayed (staging, 2026-12-11)
    it('raises a write the server refused to a caller that waits', async () => {
        const refused = Object.assign(new Error('stale queueid'), {response: {status: 409, data: {code: 'CONFLICT'}}})
        unfurlServerUpdate.mockRejectedValueOnce(refused)
        const store = makeStore()
        await expect(store.dispatch('commitPreparedMutations', {waitForCommit: true})).rejects.toBe(refused)
        expect(store.getters.hasPreparedMutations).toBe(true)
        expect(awaitQueuedWrite).not.toHaveBeenCalled()
        store.commit('clearErrors')
    })

    it('still returns normally for a caller that does not wait', async () => {
        unfurlServerUpdate.mockRejectedValueOnce(Object.assign(new Error('stale queueid'), {response: {status: 409}}))
        const store = makeStore()
        await store.dispatch('commitPreparedMutations')
        expect(store.getters.hasPreparedMutations).toBe(true)
        store.commit('clearErrors')
    })

    it('reports a write the server discarded to a caller that waits', async () => {
        awaitQueuedWrite.mockRejectedValueOnce(new Error('the last change was not saved: conflict'))
        await expect(makeStore().dispatch('commitPreparedMutations', {waitForCommit: true})).rejects.toThrow('not saved')
    })
})

describe('a deployment write on a stale base', () => {
    const errors = require('oc_vue_shared/store_modules/errors').default
    const DRAFT = 'environments/aws/org/bp/draft-one'
    const makeStore = ({updateType = 'deployment', path = DRAFT} = {}) => {
        const store = new Vuex.Store({
            modules: {updates: {...require('./deployment_template_updates').default}, errors},
            getters: {
                lookupVariableByEnvironment: () => () => null,
                hasDeployPathKey: () => () => true,
            },
        })
        store.commit('setUpdateType', updateType)
        store.commit('setUpdateObjectProjectPath', 'org/dash')
        store.commit('setUpdateObjectPath', path)
        store.commit('setEnvironmentScope', 'aws')
        store.commit('setCommitBranch', 'main')
        store.commit('useBaseState', {DeploymentTemplate: {'draft-one': {name: 'draft-one'}}})
        store.commit('pushPreparedMutation', () => [{typename: 'DeploymentTemplate', target: 'draft-one', patch: {name: 'draft-one', title: 'Draft one'}}])
        return store
    }
    const stale = () => Object.assign(new Error('stale queueid'), {response: {status: 409, data: {code: 'CONFLICT', message: 'stale queueid'}}})

    beforeEach(() => {
        getLastCommit.mockReturnValue({commit: 'base1', queueid: 0})
        refreshLatestCommit.mockResolvedValue('head2')
    })

    it('sends it again when only other drafts changed since its base', async () => {
        const store = makeStore()
        unfurlServerUpdate.mockRejectedValueOnce(stale())
        // what creating and saving a second draft commits
        fetchChangedPaths.mockResolvedValue(['unfurl.yaml', 'environments/aws/org/bp/draft-two/ensemble.yaml'])

        await store.dispatch('commitPreparedMutations')

        expect(fetchChangedPaths).toHaveBeenCalledWith('org/dash', 'base1', 'head2')
        expect(unfurlServerUpdate).toHaveBeenCalledTimes(2)
        expect(unfurlServerUpdate.mock.calls[1][0]).toEqual(unfurlServerUpdate.mock.calls[0][0])
        expect(store.getters.hasCriticalErrors).toBe(false)
    })

    it('keeps the conflict when this draft changed since its base', async () => {
        const store = makeStore()
        unfurlServerUpdate.mockRejectedValueOnce(stale())
        fetchChangedPaths.mockResolvedValue([`${DRAFT}/ensemble.yaml`])

        await store.dispatch('commitPreparedMutations')

        expect(unfurlServerUpdate).toHaveBeenCalledTimes(1)
        expect(store.getters.hasCriticalErrors).toBe(true)
        expect(store.getters.hasPreparedMutations).toBe(true)
    })

    it("keeps the conflict when the change since its base can't be read", async () => {
        const store = makeStore()
        unfurlServerUpdate.mockRejectedValueOnce(stale())
        fetchChangedPaths.mockResolvedValue(null)

        await store.dispatch('commitPreparedMutations')

        expect(unfurlServerUpdate).toHaveBeenCalledTimes(1)
        expect(store.getters.hasCriticalErrors).toBe(true)
    })

    it('keeps the conflict when the branch never moves', async () => {
        jest.useFakeTimers()
        try {
            const store = makeStore()
            unfurlServerUpdate.mockRejectedValueOnce(stale())
            refreshLatestCommit.mockResolvedValue('base1')

            const done = store.dispatch('commitPreparedMutations')
            await jest.runAllTimersAsync()
            await done

            expect(fetchChangedPaths).not.toHaveBeenCalled()
            expect(unfurlServerUpdate).toHaveBeenCalledTimes(1)
            expect(store.getters.hasCriticalErrors).toBe(true)
        } finally {
            jest.useRealTimers()
        }
    })

    // a queueid conflict at an unmoved head: another write on the same base is still queued (staging, 2026-12-10,
    // the second of two simultaneous deploys)
    it('waits for a queued write on the same base to land, then sends it again', async () => {
        jest.useFakeTimers()
        try {
            const store = makeStore()
            unfurlServerUpdate.mockRejectedValueOnce(stale())
            refreshLatestCommit.mockResolvedValueOnce('base1').mockResolvedValueOnce('base1').mockResolvedValue('head2')
            fetchChangedPaths.mockResolvedValue(['environments/aws/org/bp/draft-two/ensemble.yaml'])

            const done = store.dispatch('commitPreparedMutations')
            await jest.runAllTimersAsync()
            await done

            expect(fetchChangedPaths).toHaveBeenCalledWith('org/dash', 'base1', 'head2')
            expect(unfurlServerUpdate).toHaveBeenCalledTimes(2)
            expect(store.getters.hasPreparedMutations).toBe(false)
        } finally {
            jest.useRealTimers()
        }
    })

    it('sends it again only once', async () => {
        const store = makeStore()
        unfurlServerUpdate.mockRejectedValueOnce(stale()).mockRejectedValueOnce(stale())
        fetchChangedPaths.mockResolvedValue(['unfurl.yaml'])

        await store.dispatch('commitPreparedMutations')

        expect(unfurlServerUpdate).toHaveBeenCalledTimes(2)
        expect(store.getters.hasCriticalErrors).toBe(true)
    })

    it('never retries a write to a shared file', async () => {
        const store = makeStore({updateType: 'environment', path: 'unfurl.yaml'})
        unfurlServerUpdate.mockRejectedValueOnce(stale())
        fetchChangedPaths.mockResolvedValue([])

        await store.dispatch('commitPreparedMutations')

        expect(refreshLatestCommit).not.toHaveBeenCalled()
        expect(unfurlServerUpdate).toHaveBeenCalledTimes(1)
    })
})
