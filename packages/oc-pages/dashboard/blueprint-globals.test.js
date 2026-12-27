import axios from '~/lib/utils/axios_utils'
import {fetchProjectInfo} from 'oc_vue_shared/client_utils/projects'
import {fetchBlueprintGlobals} from './blueprint-globals'

jest.mock('~/lib/utils/axios_utils', () => ({__esModule: true, default: {get: jest.fn()}}))
jest.mock('oc_vue_shared/client_utils/projects', () => ({fetchProjectInfo: jest.fn()}))

const {gon} = window
afterEach(() => { window.gon = gon })

it("reads the project from the blueprint's page in standalone", async () => {
    window.gon = {unfurl_gui: true}
    axios.get.mockResolvedValue({data: '<html><body><div id="js-oc-project-overview" data-project-path="local:/a/bp"></div></body></html>'})
    expect(await fetchBlueprintGlobals('org/bp')).toEqual({projectPath: 'local:/a/bp'})
    axios.get.mockResolvedValue({data: '<html></html>'})
    expect(await fetchBlueprintGlobals('org/bp')).toBeNull()
})

it('asks GitLab, which names a moved project by its new path', async () => {
    window.gon = {}
    fetchProjectInfo.mockResolvedValue({path_with_namespace: 'org/new', visibility: 'public'})
    expect(await fetchBlueprintGlobals('org/old')).toEqual({projectPath: 'org/new', projectVisibility: 'public'})

    jest.spyOn(console, 'warn').mockImplementation(() => {})
    fetchProjectInfo.mockRejectedValue(new Error('404'))
    expect(await fetchBlueprintGlobals('org/gone')).toBeNull()
    console.warn.mockRestore()
})
