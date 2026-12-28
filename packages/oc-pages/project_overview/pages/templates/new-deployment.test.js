import deployments from '../../store/modules/deployments'

jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))

const TemplatesPage = require('./index.vue').default

const deployment = name => ({
    _environment: 'prod', Deployment: {[name]: {name}}, DeploymentTemplate: {[name]: {name, slug: name}},
})

async function openedDeployment({slug, query}) {
    const state = {deployments: [deployment('aws'), deployment('other')]}
    const useProjectState = jest.fn()
    const mutations = ['resetStagedChanges', 'setCommitBranch', 'setUpdateObjectProjectPath', 'setEnvironmentScope']
    await TemplatesPage.methods.fetchItems.call({
        ...Object.fromEntries(mutations.map(name => [name, jest.fn()])),
        project: {globalVars: {projectPath: 'org/app'}},
        $route: {name: 'deploymentDraftPage', params: {environment: 'prod', slug}, query},
        routeParam: () => slug,
        lookupDeployPath: () => undefined,
        userCanEdit: true, commitBranch: 'main', defaultEditBranch: 'main',
        getDeploymentDictionaries: deployments.getters.getDeploymentDictionaries(state),
        getDeploymentDictionary: deployments.getters.getDeploymentDictionary(state),
        useProjectState,
        hasCriticalErrors: true, // stops once it has looked for the deployment
    })
    return useProjectState.mock.calls[0]?.[0].root.Deployment
}

it('opens a saved draft', async () => {
    expect(await openedDeployment({slug: 'aws', query: {}})).toEqual({aws: {name: 'aws'}})
})

// the blueprint page has every deployment loaded, and ts names a template of the blueprint
it('doesn\'t open a deployment named like the template a new one starts from', async () => {
    expect(await openedDeployment({slug: 'my-app', query: {ts: 'aws', fn: 'My App'}})).toBeUndefined()
})
