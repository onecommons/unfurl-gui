jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))

const DeploymentResources = require('./deployment-resources.vue').default

// connectNodeResource reads a live Resource as `resource` and anything else by
// name as `externalResource`.
it.each([
    [{__typename: 'ResourceTemplate', name: 'shared-db'}, {externalResource: 'shared-db'}],
    [{__typename: 'Resource', name: 'live-db'}, {resource: {__typename: 'Resource', name: 'live-db'}}],
])('connects the chosen %o', async (selection, expected) => {
    const connectNodeResource = jest.fn()
    await DeploymentResources.methods.onSubmitModalConnect.call({
        selectedServiceToConnect: selection,
        connectNodeResourceData: {dependentName: 'app', dependentRequirement: 'db'},
        connectNodeResource,
    })
    expect(connectNodeResource).toHaveBeenCalledWith(expect.objectContaining({dependentName: 'app', dependentRequirement: 'db', ...expected}))
})

describe('the providers offered as a secondary', () => {
    const AWS = 'unfurl.relationships.ConnectsTo.AWSAccount'
    const K8s = 'unfurl.relationships.ConnectsTo.K8sCluster'
    const {environmentProviderTypes, availableProviderTypes} = DeploymentResources.computed
    const offered = (connections, cards = []) => {
        const self = {
            selectingProvider: true,
            getCurrentEnvironment: {connections},
            getPrimaryCard: {name: 'primary_provider', type: Object.values(connections)[0]?.type},
            getCardsInTopology: () => cards,
            resolveResourceTypeFromAny: type => ({name: type}),
        }
        self.environmentProviderTypes = environmentProviderTypes.call(self)
        return availableProviderTypes.call(self).map(t => t.name)
    }

    it('leaves out the primary provider\'s type', () => {
        const types = offered({primary_provider: {type: `${AWS}@unfurl.cloud/onecommons/std`}})
        expect(types).not.toContain(AWS)
        expect(types).toContain(K8s)
        expect(types).toHaveLength(4)
    })

    it('leaves out a secondary already added, saved or not, and ignores other cards', () => {
        const types = offered(
            {primary_provider: {type: AWS}},
            [{name: 'kubernetes', type: K8s}, {name: 'dns', type: 'GoogleCloudDNSZone'}],
        )
        expect(types).not.toContain(K8s)
        expect(types).toHaveLength(3)
    })
})
