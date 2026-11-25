import {cloudmapConnections} from './cloudmap-services'
// testing-shared/cloudmap-services-fixture.py: /cloudmap?kind=services answers from
// unfurl's own walk, for today's records and for the ones the analyzer is to write
import fixture from './cloudmap-services.fixture.json'

const ODOO = 'Odoo@unfurl.cloud/onecommons/blueprints/odoo'
const ENSEMBLE = 'git://unfurl.cloud/feb20a/dashboard.git#:environments/aws/onecommons/blueprints/odoo/odoo-aws-1/ensemble.yaml'
const options = {requirementType: fixture.type, homeProjectPath: 'home/dashboard'}

const odooInstance = {
    __typename: 'ResourceTemplate',
    name: 'odoo-aws-1__the_app',
    title: 'Odoo (example.com/oodo)',
    type: ODOO,
    directives: ['select'],
    imported: 'odoo-aws-1:the_app',
    properties: [],
    dependencies: [],
    metadata: {extends: [ODOO, fixture.type]},
    _sourceinfo: {file: 'ensemble-template.yaml#spec/service_template', url: 'https://unfurl.cloud/onecommons/blueprints/odoo.git', incomplete: true},
    _cloudmap: {service: 'https://example.com/oodo', ensemble: ENSEMBLE, instance: 'the_app'},
}

// the response also holds a service whose deploy failed, one in the home project,
// and one whose instantiation the walk didn't reach
it("makes an instance of each deployed service outside the home project, naming the root node from the ensemble's artifact", () => {
    expect(cloudmapConnections(fixture.response, options)).toEqual([odooInstance])
})

it('reads the node name and status the analyzer is to record', () => {
    expect(cloudmapConnections(fixture.labelledResponse, options)).toEqual([odooInstance])
})

it("keeps the home project's services without its path", () => {
    expect(cloudmapConnections(fixture.response, {requirementType: fixture.type}).map(i => i.name))
        .toEqual(['home-odoo__the_app', 'odoo-aws-1__the_app'])
})

// recorded by an unfurl that keyed a service with no url output by the ensemble's uri
it("offers no service that isn't a url to connect to", () => {
    const response = JSON.parse(JSON.stringify(fixture.response))
    const services = response.result.services
    services['https://example.com/dashboard.git#:environments/aws/odoo-aws-1/ensemble.yaml'] = services['https://example.com/oodo']
    delete services['https://example.com/oodo']
    expect(cloudmapConnections(response, options)).toEqual([])
})

it('makes none from a missing response', () => {
    expect(cloudmapConnections(undefined, options)).toEqual([])
})
