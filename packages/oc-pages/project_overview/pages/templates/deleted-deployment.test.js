jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))

const {methods} = require('./index.vue').default
const PATH = 'environments/prod/org/app/my-app'

async function editor({query = {}, paths = [PATH]} = {}) {
    const self = {
        $route: {name: 'deploymentDraftPage', params: {environment: 'prod', slug: 'my-app'}, query},
        project: {globalVars: {projectPath: 'org/app'}},
        routeParam: () => 'my-app',
        userCanEdit: true, commitBranch: 'main', defaultEditBranch: 'main',
        getHomeProjectPath: 'me/dashboard', getDeploymentDictionaries: [],
        lookupDeployPath: () => paths.map(name => ({name, environment: 'prod'}))[0],
        hasDeployPathKey: key => paths.includes(key),
        hasCriticalErrors: true, // stops loading once it has looked for the deployment
        openedDeployPath: null,
    }
    for(const name of ['resetStagedChanges', 'setCommitBranch', 'setUpdateObjectProjectPath', 'setEnvironmentScope', 'setCommitMessage',
        'setUpdateType', 'clearPreparedMutations', 'commitPreparedMutations', 'leaveForDeployments']) self[name] = jest.fn()
    self.createError = jest.fn(() => { self.hasCriticalErrors = true })
    await methods.fetchItems.call(self)
    self.hasCriticalErrors = false
    self.commitPreparedMutations.mockImplementation(async () => { self.hasCriticalErrors = true }) // nothing after the save matters here
    return {self, paths}
}

beforeEach(() => { window.gon = {}; sessionStorage.clear() })

// the store sends create_ensemble for a path that isn't listed
it.each([['draft'], [undefined]])('leaves instead of saving a deployment deleted since it was opened (%s)', async type => {
    const {self, paths} = await editor()
    paths.length = 0

    expect(await methods.triggerSave.call(self, type)).toBe(false)

    expect(self.commitPreparedMutations).not.toHaveBeenCalled()
    expect(self.createError).toHaveBeenCalledWith(expect.objectContaining({severity: 'critical'})) // stops a deploy that saves first
    expect(self.clearPreparedMutations).toHaveBeenCalled()
    expect(JSON.parse(sessionStorage['oc_flash']).message).toContain('was deleted')
    expect(self.leaveForDeployments).toHaveBeenCalled()
})

it.each([
    ['a deployment that is still there', {}],
    ['a new draft', {query: {ts: 'aws', fn: 'My App'}, paths: []}],
    ['a new draft named like a deployment of another blueprint', {query: {ts: 'aws', fn: 'My App'}, paths: ['environments/prod/org/other/my-app']}],
])('saves %s', async (_case, options) => {
    const {self} = await editor(options)
    await methods.triggerSave.call(self, 'draft')
    expect(self.commitPreparedMutations).toHaveBeenCalled()
    expect(self.leaveForDeployments).not.toHaveBeenCalled()
})
