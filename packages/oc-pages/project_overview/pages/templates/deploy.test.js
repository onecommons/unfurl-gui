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

// A deployment hook returning false makes deployInto resolve false: nothing
// was triggered, so the page must not move on to the deployment's console.
it('stays on the page when a deployment hook cancels the deploy', async () => {
    window.gon = {}
    const self = {
        createFlash: jest.fn(), setUpdateType: jest.fn(), setCommitMessage: jest.fn(),
        triggerSave: jest.fn(() => Promise.resolve(true)),
        deployInto: jest.fn(() => Promise.resolve(false)),
        hasCriticalErrors: false, deploymentParams: {}, durationOfAlerts: 0,
        $route: {query: {}, params: {environment: 'prod', slug: 'app'}},
        $router: {resolve: jest.fn(() => ({href: '/'}))},
        getHomeProjectPath: 'me/dashboard',
        dataWritten: false,
    }
    const replaceState = jest.spyOn(window.history, 'replaceState')
    await TemplatesPage.methods.deploy.call(self, {})
    expect(self.dataWritten).toBe(false)
    expect(replaceState).not.toHaveBeenCalled()
})

// a write refused as stale left Deploy disabled beside the error, so the
// page looked hung and could not be retried
it.each([
    ['the save fails', {triggerSave: function() { this.hasCriticalErrors = true; return Promise.resolve() }}],
    ['the deploy throws', {deployInto: () => Promise.reject(new Error('409'))}],
    ['a hook cancels it', {deployInto: () => Promise.resolve(false)}],
])('lets Deploy be pressed again when %s', async (_case, overrides) => {
    window.gon = {}
    const self = {
        createFlash: jest.fn(), createError: jest.fn(), setUpdateType: jest.fn(), setCommitMessage: jest.fn(),
        triggerSave: jest.fn(() => Promise.resolve(true)),
        deployInto: jest.fn(() => Promise.resolve({})),
        hasCriticalErrors: false, deploymentParams: {}, durationOfAlerts: 0,
        $route: {query: {}, params: {environment: 'prod', slug: 'app'}},
        $router: {resolve: jest.fn(() => ({href: '/'}))},
        getHomeProjectPath: 'me/dashboard',
        startedTriggeringDeployment: false,
        ...overrides,
    }
    await TemplatesPage.methods.deploy.call(self, {})
    expect(self.startedTriggeringDeployment).toBe(false)
})
