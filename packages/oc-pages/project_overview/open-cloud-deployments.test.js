// The project overview's open cloud deployments, from the cloudmap
// (open-cloud-deployments.ts)
import {openCloudDeployments, fetchOpenCloudDeployments} from './open-cloud-deployments'

let mockAnswers = []
const mockQueries = []
const mockOptions = []
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getCloudmap: (query, options) => {
        mockQueries.push(new URLSearchParams(query.join('&')))
        mockOptions.push(options)
        const answer = mockAnswers.shift()
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
    },
}))

const ENSEMBLE = 'cloudmap.artifacts.unfurl.Ensemble'
const AWS = 'unfurl.relationships.ConnectsTo.AWSAccount'
const DASHBOARD = 'git://unfurl.cloud/testbed/dashboard.git'
const DEPLOYED = `${DASHBOARD}#:environments/aws/onecommons/blueprints/discourse/discourse-public/ensemble.yaml`
const SELF_HOSTED = `${DASHBOARD}#:environments/home/onecommons/blueprints/discourse/at-home/ensemble.yaml`
const FAILED = `${DASHBOARD}#:environments/aws/onecommons/blueprints/discourse/broken/ensemble.yaml`
const SOURCE = 'git://unfurl.cloud/onecommons/blueprints/discourse.git#:ensemble-template.yaml%23spec/service_template'

// as /cloudmap?kind=instantiations&type=<Ensemble> answers
// with the services they instantiated, followed
const response = {
    result: {instantiations: {
        [DEPLOYED]: {
            type: {[ENSEMBLE]: {status: 'present'}},
            inputs: {implementation_requirements: {[AWS]: null}},
            instantiated: {the_app: {'https://discourse.example.com': null}},
        },
        // an older unfurl keyed a service with no url output by the ensemble's uri
        [SELF_HOSTED]: {type: {[ENSEMBLE]: null}, instantiated: {the_app: {[`${SELF_HOSTED.replace('git://', 'https://')}`]: null}}},
        [FAILED]: {type: {[ENSEMBLE]: {status: 'failed'}}, inputs: {implementation_requirements: {[AWS]: null}}},
    }},
    followed: {services: {'https://discourse.example.com': {}, [SELF_HOSTED.replace('git://', 'https://')]: {}}},
}

beforeEach(() => {
    mockAnswers = []
    mockQueries.length = 0
    mockOptions.length = 0
})

test('lists each live deployment with its project, environment and cloud', () => {
    const testbed = {name: 'testbed/dashboard', url: 'https://unfurl.cloud/testbed/dashboard'}
    expect(openCloudDeployments(response, 'https://unfurl.cloud')).toEqual([
        {
            cloud: AWS,
            testbed,
            deployment: {name: 'discourse-public', url: 'https://unfurl.cloud/testbed/dashboard/-/deployments/aws/discourse-public'},
            publicUrl: 'https://discourse.example.com',
        },
        {
            cloud: '',
            testbed,
            deployment: {name: 'at-home', url: 'https://unfurl.cloud/testbed/dashboard/-/deployments/home/at-home'},
            publicUrl: '',
        },
    ])
})

test("links to the page's own server when it hosts the project", () => {
    const key = DEPLOYED.replace('unfurl.cloud', 'gdk.test')
    const [first] = openCloudDeployments({result: {instantiations: {[key]: {}}}}, 'http://gdk.test:3000')
    expect(first.testbed.url).toBe('http://gdk.test:3000/testbed/dashboard')
})

test("asks, in the public view, for the ensembles deployed from the type's blueprint", async () => {
    const TYPE = 'DiscourseApp@unfurl.cloud/onecommons/blueprints/discourse'
    mockAnswers = [{result: {types: {[TYPE]: {source: SOURCE}}}}, response]

    expect(await fetchOpenCloudDeployments(TYPE)).toHaveLength(2)

    const [typeQuery, query] = mockQueries
    expect(typeQuery.get('kind')).toBe('types')
    expect(typeQuery.get('key')).toBe(TYPE)
    expect(query.get('kind')).toBe('instantiations')
    expect(query.get('type')).toBe(ENSEMBLE)
    expect(query.get('filter')).toBe(`/source=${JSON.stringify(SOURCE)}`)
    // and the services they run
    expect(query.get('rels')).toBe('instantiated')
    expect(Number(query.get('follow'))).toBeGreaterThan(0)
    expect(query.get('select').split(',')).toContain('/instantiated')
    // the user's own are under Your Deployments
    expect(mockOptions).toEqual([{publicView: true}, {publicView: true}])
})

test('lists nothing for a type with no recorded blueprint', async () => {
    mockAnswers = [{result: {types: {T: {}}}}]
    expect(await fetchOpenCloudDeployments('T')).toEqual([])
    expect(mockQueries).toHaveLength(1)
})

// as axios rejects the server's 404: a blueprint the cloudmap hasn't analyzed
const notFound = Object.assign(new Error('Request failed with status code 404'), {response: {status: 404}})

test("lists nothing for a type the cloudmap doesn't record", async () => {
    mockAnswers = [notFound]
    expect(await fetchOpenCloudDeployments('Nestedcloud@unfurl.cloud/onecommons/blueprints/nestedcloud')).toEqual([])
    expect(mockQueries).toHaveLength(1)
})

test('still fails when the cloudmap does', async () => {
    mockAnswers = [Object.assign(new Error('Request failed with status code 500'), {response: {status: 500}})]
    await expect(fetchOpenCloudDeployments('T')).rejects.toThrow('500')
})
