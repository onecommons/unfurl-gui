import type {Store} from 'vuex'
import type {RouteLocationRaw, Router} from '@gitlab/vue-router-vue3'
import {unfurlServerUrlDev} from 'oc_vue_shared/storage-keys'
import {OC_PROJECT_VIEW_DRAFT_DEPLOYMENT} from '../../project_overview/router/constants'

// A page load reads the deployments again; after this long, they may have changed
const MAX_PAGE_AGE_MS = 5 * 60 * 1000

/**
 * Opens a draft's editor without loading a page, or returns false where only
 * the blueprint's page would show it with current data.
 */
export async function openEditorInDashboard(to: RouteLocationRaw, {$router, $store}: {$router: Router, $store: Store<unknown>}): Promise<boolean> {
    const {isDashboardLoaded, deploymentsProgress, hasCriticalErrors, getHomeProjectPath} = $store.getters
    const {name, params} = $router.resolve(to)
    if(
        name != OC_PROJECT_VIEW_DRAFT_DEPLOYMENT
        || !isDashboardLoaded || deploymentsProgress
        // the editor stops loading at one, whatever caused it
        || hasCriticalErrors
        || decodeURIComponent(params.dashboard as string) != getHomeProjectPath
        // only the blueprint page's router applies this setting
        || unfurlServerUrlDev(`${(params.project as string[]).join('/')}/-/overview`)
        || performance.now() >= MAX_PAGE_AGE_MS
    ) return false
    await $router.push(to)
    window.scrollTo(0, 0)
    return true
}
