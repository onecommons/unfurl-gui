// /cloud from the cloudmap draws what it drew from the /types export: the same
// std checkout read both ways (testing-shared/cloud-catalog-parity.py)
import fixture from './cloud-catalog-parity.fixture.json'
import getFormattedData from './formatted-data'
import getData from './raw-data'
import {getCatalog} from './cloudmap-catalog'

jest.mock('./raw-data', () => ({__esModule: true, default: jest.fn()}))
jest.mock('oc_vue_shared/client_utils/unfurl-server', () => ({
    getCloudmap: jest.fn(() => Promise.resolve({result: {types: require('./cloud-catalog-parity.fixture.json').cloudmapTypes}})),
    fetchCloudmapTypes: jest.fn(() => Promise.resolve({})),
}))

// what the chart draws of each type: where it sits, and what the bubble and its tooltip show
async function drawn(data, categoryTitle) {
    getData.mockResolvedValue(JSON.parse(JSON.stringify(data)))
    const entries = await getFormattedData()
    return Object.fromEntries(entries.map(({category, cloud, type}) => [type.name, {
        category: categoryTitle(category),
        cloud,
        title: type.title,
        icon: type.icon,
        // the cloudmap stores the template's protocol-relative link as https
        details_url: type.details_url?.replace(/^\/\//, 'https://'),
        // the provider type's icon a bubble overlays, from a sibling type
        genericIcon: type.genericIcon,
        components: (type.metadata?.components || []).map(c => c.name),
    }]))
}

let fromTypes, fromCloudmap

beforeAll(async () => {
    // formatted-data logs every url it templates
    jest.spyOn(console, 'log').mockImplementation(() => {})
    const {categories} = fixture.typesExport.Overview
    fromTypes = await drawn(fixture.typesExport, id => categories[id]?.title ?? id)
    fromCloudmap = await drawn(await getCatalog(), title => title)
})

test('draws the same types', () => {
    expect(Object.keys(fromCloudmap).sort()).toEqual(Object.keys(fromTypes).sort())
    expect(Object.keys(fromTypes).length).toBeGreaterThan(20)
})

test('puts each type in the same category and cloud, drawn the same', () => {
    expect(fromCloudmap).toEqual(fromTypes)
})
