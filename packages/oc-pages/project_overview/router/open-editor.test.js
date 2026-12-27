import {openEditor} from './open-editor'
import * as routes from './constants'

const HOME = 'alice/dashboard'
const route = (query = {}) => ({
    name: routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT,
    params: {dashboard: HOME, environment: 'prod', slug: 'my-app'},
    query: {ts: 'aws', fn: 'My App', tn: 'aws', ...query},
})

function setup({existing, ready = true} = {}) {
    const calls = []
    const $router = {
        resolve: () => ({href: '/editor'}),
        replace: jest.fn(async () => { await null; calls.push('cleared') }),
        push: jest.fn(async () => { calls.push('pushed') }),
    }
    const $store = {getters: {
        environmentsAreReady: ready,
        getHomeProjectPath: HOME,
        lookupDeployPath: (name, environment) => existing == `${environment}/${name}` ? {} : undefined,
    }}
    return {$router, $store, calls}
}

describe('openEditor', () => {
    const {location} = window
    beforeEach(() => {
        delete window.location
        window.location = {href: ''}
        window.scrollTo = jest.fn()
        jest.spyOn(performance, 'now').mockReturnValue(1000)
    })
    afterEach(() => {
        window.location = location
        jest.restoreAllMocks()
    })

    it('opens a new deployment without loading a page, once the dialog\'s query is cleared', async () => {
        const context = setup()
        await openEditor(route(), HOME, context)
        expect(context.$router.push).toHaveBeenCalledWith(route())
        expect(context.calls).toEqual(['cleared', 'pushed'])
        expect(window.location.href).toBe('')
    })

    it.each([
        ['another dashboard', {dashboard: 'bob/dashboard'}],
        ['an unreleased version', {query: {bprev: 'main'}}],
        ['a deployment that exists', {existing: 'prod/my-app'}],
        ['environments still loading', {ready: false}],
        ['a page open for a long time', {age: 5 * 60 * 1000}],
        ['a blueprint\'s own template', {name: routes.OC_PROJECT_VIEW_CREATE_TEMPLATE}],
    ])('loads the page for %s', async (_, {dashboard = HOME, query, name, age, ...store}) => {
        if(age) performance.now.mockReturnValue(age)
        const context = setup(store)
        await openEditor({...route(query), ...(name && {name})}, dashboard, context)
        expect(window.location.href).toBe('/editor')
        expect(context.$router.push).not.toHaveBeenCalled()
    })
})

describe('returnToBlueprint', () => {
    const {location} = window
    let editor
    beforeEach(() => {
        jest.isolateModules(() => { editor = require('./open-editor') })
        delete window.location
        window.location = {href: ''}
        window.scrollTo = jest.fn()
        jest.spyOn(performance, 'now').mockReturnValue(1000)
    })
    afterEach(() => {
        window.location = location
        jest.restoreAllMocks()
    })

    it('loads the page when the editor was opened by its address, which reads no other environments', async () => {
        const context = setup()
        await editor.returnToBlueprint(context)
        expect(context.$router.push).not.toHaveBeenCalled()
        expect(window.location.href).toBe('/editor')
    })

    it('stays in the page when the editor was opened there, until it is old', async () => {
        const context = setup()
        await editor.openEditor(route(), HOME, context)
        await editor.returnToBlueprint(context)
        expect(context.$router.push).toHaveBeenLastCalledWith({name: routes.OC_PROJECT_VIEW_HOME})
        expect(window.location.href).toBe('')

        performance.now.mockReturnValue(6 * 60 * 1000)
        await editor.returnToBlueprint(context)
        expect(window.location.href).toBe('/editor')
    })
})
