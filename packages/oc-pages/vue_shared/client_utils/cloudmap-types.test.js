import {cloudmapTypes} from './cloudmap-types'
// testing-shared/cloudmap-types-oracle.py: a /cloudmap response, and what
// unfurl's _get_cloudmap_types makes of the same document
import fixture from './cloudmap-types.fixture.json'

it("makes the same types as unfurl's _get_cloudmap_types", () => {
    expect(cloudmapTypes(fixture.response)).toEqual(fixture.expected)
})

// a server that ignores `rels` answers with the whole walk, which holds the same records
it('makes the same types from an unrestricted walk', () => {
    expect(cloudmapTypes(fixture.unrestrictedResponse)).toEqual(fixture.expected)
})

it('makes none from an empty or missing response', () => {
    expect(cloudmapTypes(undefined)).toEqual({})
    expect(cloudmapTypes({result: {}})).toEqual({})
})
