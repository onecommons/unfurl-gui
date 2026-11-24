import {getCatalog} from './cloudmap-catalog'

// the /types export /cloud read before the cloudmap held its types: kept for a
// cloud server whose cloudmap hasn't been analyzed with them yet
const DEFAULT_TYPES_URL = '/services/unfurl-server/types?auth_project=onecommons%2Fstd&cloudmap=onecommons/cloudmap&file=dummy-ensemble.yaml'

function fetchTypesExport() {
    // read lazily: gitlab injects data-cloudmap server-side, standalone falls back
    const container = document.querySelector('div#chart')
    const typesUrl = container?.dataset?.cloudmap || DEFAULT_TYPES_URL
    return fetch(typesUrl).then(res => res.json())
}

export default function getData() {
    if(!getData.promise) {
        getData.promise = getCatalog()
            // a category is what an analysis that records the catalog writes;
            // a cloudmap with none was analyzed before, so has nothing to draw
            .then(catalog => Object.values(catalog.ResourceType).some(type => type.metadata?.category) ? catalog : fetchTypesExport())
            .catch(e => {
                console.warn('Could not read the catalog from the cloudmap', e)
                return fetchTypesExport()
            })
    }

    return getData.promise
}
