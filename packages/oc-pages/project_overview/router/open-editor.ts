import type {Store} from 'vuex'
import type {LocationQueryRaw, Router} from '@gitlab/vue-router-vue3'
import * as routes from './constants'

interface EditorRoute {
    name: string
    params: {dashboard: string, environment: string, slug: string}
    query: LocationQueryRaw
}

// A page load reads the environments again; after this long, they may have changed
const MAX_PAGE_AGE_MS = 5 * 60 * 1000

function canOpenInPlace({name, params, query}: EditorRoute, dashboard: string, store: Store<unknown>): boolean {
    const {environmentsAreReady, getHomeProjectPath, lookupDeployPath} = store.getters
    return name == routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT
        && environmentsAreReady
        // main.vue switches dashboards only on a page load
        && dashboard == getHomeProjectPath
        // the page has loaded the release, and the editor would merge this version into it
        && !query.bprev
        && !lookupDeployPath(params.slug, params.environment)
        && performance.now() < MAX_PAGE_AGE_MS
}

// An editor the page itself was loaded on has read one environment and no
// deployments, too little for the blueprint page
let openedInPlace = false

/**
 * Opens the editor from the blueprint page, without loading a page where that
 * shows the same thing. `dashboard` is the project's path; the route's own
 * param may be encoded.
 */
export async function openEditor(route: EditorRoute, dashboard: string, {$router, $store}: {$router: Router, $store: Store<unknown>}): Promise<void> {
    const inPlace = canOpenInPlace(route, dashboard, $store)
    const {href} = $router.resolve(route)
    // so that Back doesn't open the dialog again
    const cleared = $router.replace({query: {}})
    if(!inPlace) {
        window.location.href = href
        return
    }
    await cleared
    await $router.push(route)
    openedInPlace = true
    window.scrollTo(0, 0)
}

/** Leaves the editor for the blueprint page, without loading a page if openEditor didn't. */
export async function returnToBlueprint({$router}: {$router: Router}): Promise<void> {
    const blueprint = {name: routes.OC_PROJECT_VIEW_HOME}
    if(!openedInPlace || performance.now() >= MAX_PAGE_AGE_MS) {
        window.location.href = $router.resolve(blueprint).href
        return
    }
    await $router.push(blueprint)
    window.scrollTo(0, 0)
}
