import {getCappedCatalog} from './cloudmap-catalog'

// the /types export /cloud read before the cloudmap held its types: kept for a
// cloud server whose cloudmap hasn't been analyzed with them yet
const DEFAULT_TYPES_URL = '/services/unfurl-server/types?auth_project=onecommons%2Fstd&cloudmap=onecommons/cloudmap&file=dummy-ensemble.yaml'

function fetchTypesExport() {
    // read lazily: gitlab injects data-cloudmap server-side, standalone falls back
    const container = document.querySelector('div#chart')
    const typesUrl = container?.dataset?.cloudmap || DEFAULT_TYPES_URL
    return fetch(typesUrl).then(res => res.json())
}

// {ResourceType, Overview}, and from the cloudmap `more`: the circles with
// types beyond those loaded (cloudmap-catalog.ts getCappedCatalog)
export default function getData() {
    if(!getData.promise) {
        // ?bubbles=N: how many bubbles a circle shows before "+K more"
        const bubbles = Number(new URLSearchParams(window.location.search).get('bubbles')) || undefined
        getData.promise = getCappedCatalog(bubbles)
            // none deployable with a category: analyzed before they were recorded
            .then(catalog => catalog || fetchTypesExport())
            .catch(e => {
                console.warn('Could not read the catalog from the cloudmap', e)
                return fetchTypesExport()
            })
    }

    return getData.promise
}
