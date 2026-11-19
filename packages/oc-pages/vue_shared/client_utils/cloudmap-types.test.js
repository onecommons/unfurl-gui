import {cloudmapTypes} from './cloudmap-types'
// testing-shared/cloudmap-types-oracle.py: a /cloudmap response, and what
// unfurl's _get_cloudmap_types makes of the same document
import fixture from './cloudmap-types.fixture.json'

it("makes the same types as unfurl's _get_cloudmap_types", () => {
    expect(cloudmapTypes(fixture.response)).toEqual(fixture.expected)
})

// A server without `rels` walks everything, and reaches an artifact's repository only
// through its `references`: Odoo has some, and NoRepoApp's repository has no record.
it('makes the same types from an unrestricted walk, where it reaches the repository', () => {
    const types = cloudmapTypes(fixture.unrestrictedResponse)
    for(const name of ['Odoo@unfurl.cloud/onecommons/blueprints/odoo', 'NoRepoApp@example.com/org/norepo']) {
        expect(types[name]).toEqual(fixture.expected[name])
    }
})

it('makes none from an empty or missing response', () => {
    expect(cloudmapTypes(undefined)).toEqual({})
    expect(cloudmapTypes({result: {}})).toEqual({})
})
