import {getCappedCatalog} from './cloudmap-catalog'

const EMPTY_CATALOG = {ResourceType: {}, Overview: {categories: {}, documentation_url_template: ''}, more: []}

// {ResourceType, Overview} from the cloudmap, and `more`: the circles with
// types beyond those loaded (cloudmap-catalog.ts getCappedCatalog). A cloudmap
// with no deployable types draws an empty chart.
export default function getData() {
    if(!getData.promise) {
        // ?bubbles=N: how many bubbles a circle shows before "+K more"
        const bubbles = Number(new URLSearchParams(window.location.search).get('bubbles')) || undefined
        getData.promise = getCappedCatalog(bubbles)
            .then(catalog => {
                if(!catalog) console.warn('The cloudmap records no deployable types to draw')
                return catalog || EMPTY_CATALOG
            })
            .catch(e => {
                console.warn('Could not read the catalog from the cloudmap', e)
                return EMPTY_CATALOG
            })
    }

    return getData.promise
}
