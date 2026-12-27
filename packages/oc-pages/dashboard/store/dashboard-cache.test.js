import {readDashboardCache, writeDashboardCache} from './dashboard-cache'

const context = {
    environment: {name: 'prod', primary_provider: {type: 'AWS', secret: 'hush'}, instances: {db: {password: 'hush'}}},
    environmentName: 'prod',
    deployment: {name: 'app', title: 'App', __typename: 'Deployment', status: 1, workflow: 'deploy', deployTime: new Date('2026-01-02T03:04:05Z'), url: 'https://user:hush@app'},
    application: {name: 'bp', title: 'Blueprint', projectPath: 'org/bp', projectIcon: Promise.resolve('icon')},
    resource: {name: 'web', title: 'web', status: 1, attributes: [{name: 'password', value: 'hush'}], computedProperties: [{value: 'hush'}]},
    type: 'Web',
}
const items = [{id: 'prod.app.web', ...context, context}]

beforeEach(() => localStorage.clear())

it('restores what a row shows', () => {
    writeDashboardCache('org/dash', items)
    const [item] = readDashboardCache('org/dash')
    expect(item.id).toBe('prod.app.web')
    expect(item.context).toMatchObject({
        cached: true, environmentName: 'prod', type: 'Web',
        environment: {name: 'prod', primary_provider: {type: 'AWS'}},
        deployment: {name: 'app', status: 1, deployTime: '2026-01-02T03:04:05.000Z'},
        application: {title: 'Blueprint'}, resource: {name: 'web', status: 1},
    })
    expect(item).toMatchObject(item.context)
})

it('stores no attributes, properties or urls', () => {
    writeDashboardCache('org/dash', items)
    expect(JSON.stringify({...localStorage})).not.toContain('hush')
})

it('has nothing for another project, or for data it cannot read', () => {
    writeDashboardCache('org/dash', items)
    expect(readDashboardCache('org/other')).toEqual([])
    for(const bad of ['{', '{"version":0,"rows":[]}', '{"version":1}']) {
        localStorage.setItem('unfurl-gui:dashboard:org/dash', bad)
        expect(readDashboardCache('org/dash')).toEqual([])
    }
})
