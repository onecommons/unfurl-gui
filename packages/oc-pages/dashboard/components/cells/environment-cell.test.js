import {mount, flushPromises} from '@vue/test-utils'
import EnvironmentCell from './environment-cell.vue'

jest.mock('oc_vue_shared/components/oc', () => ({DetectIcon: {name: 'DetectIcon', props: ['type', 'size'], render: () => null}}))
jest.mock('oc_vue_shared/client_utils/environments', () => ({fetchDashboardProviders: jest.fn()}))
const {fetchDashboardProviders} = require('oc_vue_shared/client_utils/environments')

const $store = {getters: {getHomeProjectPath: 'me/dashboard'}, commit: jest.fn()}
const mountCell = environment => mount(EnvironmentCell, {
    props: {environment, noRouter: true},
    global: {mocks: {$store}, config: {errorHandler: e => { throw e }}},
})

beforeEach(() => { window.gon = {} })

// merge-requests-table passes null when a merge request's environment
// label names no known environment.
it('renders nothing for a missing environment', async () => {
    const errors = []
    const wrapper = mount(EnvironmentCell, {
        props: {environment: null, noRouter: true},
        global: {mocks: {$store}, config: {errorHandler: e => errors.push(e)}},
    })
    await flushPromises()
    expect(errors).toEqual([])
    expect(wrapper.html()).toBe('<!--v-if-->')
})

it('falls back to the provider the dashboard records', async () => {
    fetchDashboardProviders.mockResolvedValue({providersByEnvironment: {prod: ['aws']}})
    const wrapper = mountCell({name: 'prod'})
    await flushPromises()
    expect(wrapper.findComponent({name: 'DetectIcon'}).props('type')).toBe('aws')
})

it('shows no provider when the dashboard records none', async () => {
    fetchDashboardProviders.mockResolvedValue({providersByEnvironment: {}})
    const wrapper = mountCell({name: 'prod'})
    await flushPromises()
    expect(wrapper.findComponent({name: 'DetectIcon'}).exists()).toBe(false)
})

it.each([
    ['opens in the dashboard without a page load', false, {name: 'dashboardEnvironments', params: {name: 'prod'}}, undefined],
    ['loads the dashboard from another page', true, undefined, expect.stringContaining('/-/environments/prod')],
])('%s', async (_, noRouter, to, href) => {
    fetchDashboardProviders.mockResolvedValue({providersByEnvironment: {}})
    const RouterLink = {name: 'RouterLink', props: ['to'], template: '<a><slot/></a>'}
    const wrapper = mount(EnvironmentCell, {
        props: {environment: {name: 'prod'}, noRouter},
        global: {mocks: {$store}, components: {RouterLink}},
    })
    await flushPromises()
    const link = wrapper.findComponent({name: 'RouterLink'})
    expect(link.exists() ? link.props('to') : undefined).toEqual(to)
    expect(wrapper.find('a').attributes('href')).toEqual(href)
    expect(wrapper.text()).toContain('prod')
})
