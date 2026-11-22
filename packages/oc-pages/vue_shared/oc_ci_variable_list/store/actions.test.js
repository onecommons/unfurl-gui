jest.mock('~/api', () => ({__esModule: true, default: {environments: jest.fn()}}))
jest.mock('oc_vue_shared/client_utils/oc-flash', () => ({__esModule: true, default: jest.fn()}))

import Api from '~/api'
import createFlash from 'oc_vue_shared/client_utils/oc-flash'
import {fetchEnvironments} from './actions'

beforeEach(() => {
    Api.environments.mockReset().mockResolvedValue({data: []})
    createFlash.mockReset()
})

const context = (projectId, homeProjectPath) => ({
    dispatch: jest.fn(),
    state: {projectId},
    rootGetters: {getHomeProjectPath: homeProjectPath},
})

describe('fetchEnvironments', () => {
    it('uses the project id the page was rendered with', async () => {
        await fetchEnvironments(context('42', 'org/dash'))
        expect(Api.environments).toHaveBeenCalledWith('42')
    })

    // the fork renders the id only on a page loaded at an environment's url;
    // reached within the dashboard it asked for /projects/undefined/environments
    it('falls back to the dashboard project when no id was rendered', async () => {
        await fetchEnvironments(context(undefined, 'org/dash'))
        expect(Api.environments).toHaveBeenCalledWith('org/dash')
        expect(createFlash).not.toHaveBeenCalled()
    })

    it('asks for nothing, and reports nothing, when it knows no project', async () => {
        await fetchEnvironments(context(undefined, undefined))
        expect(Api.environments).not.toHaveBeenCalled()
        expect(createFlash).not.toHaveBeenCalled()
    })
})
