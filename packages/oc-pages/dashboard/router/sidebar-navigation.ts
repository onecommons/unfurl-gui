import type {Router} from '@gitlab/vue-router-vue3'

/*
 * GitLab's super sidebar is rendered by the server, with the current page's
 * item marked `selected`. These keep it in step with the dashboard's router,
 * as GitLab's own single-page apps do (updateActiveNavigation in
 * vue_shared/spa/utils/dom_utils.js), so its links can be SPA transitions.
 * Standalone has no sidebar, and each function does nothing there.
 */

const SIDEBAR_LINKS = ':is(#super-sidebar-pinned-section, #super-sidebar-non-static-section) a[href]'

function routerBase(router: Router) {
    return router.options.history.base.replace(/\/$/, '')
}

// the router-relative path for an absolute one, or null if it is outside the dashboard
function inDashboard(router: Router, pathname: string) {
    const base = routerBase(router)
    if (!isUnder(pathname, router.dashboardBase ?? base)) return null
    return pathname.slice(base.length) || '/'
}

function isUnder(pathname: string, linkPath: string) {
    return pathname == linkPath || pathname.startsWith(`${linkPath.replace(/\/$/, '')}/`)
}

/** Marks the sidebar link that `pathname` falls under, the most specific one. */
export function markActiveSidebarLink(pathname: string) {
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(SIDEBAR_LINKS))
    if (!links.length) return
    const matching = links.filter(a => a.origin == location.origin && isUnder(pathname, a.pathname))
    const longest = Math.max(...matching.map(a => a.pathname.length))
    links.forEach(a => a.classList.toggle('selected', matching.includes(a) && a.pathname.length == longest))
}

function sidebarClickHandler(router: Router, onNavigate: () => unknown) {
    return (e: MouseEvent) => {
        if (e.defaultPrevented || e.button != 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>(SIDEBAR_LINKS)
        if (!a || (a.target && a.target != '_self') || a.origin != location.origin || a.hash) return
        const path = inDashboard(router, a.pathname)
        if (path === null) return
        const resolved = router.resolve(path + a.search)
        // the catch-all route has no name: leave those links to the server
        if (!resolved.name) return
        e.preventDefault()
        // a sidebar click reloaded the page, and so the data, before it became
        // a transition: refresh it as well, behind what is already on screen
        router.push(resolved.fullPath).then(onNavigate, () => {})
    }
}

/**
 * Routes clicks on the sidebar's links into the dashboard, calling `onNavigate`
 * after each, and keeps the sidebar's highlight current.
 */
export function syncSidebar(router: Router, onNavigate: () => unknown = () => {}) {
    document.addEventListener('click', sidebarClickHandler(router, onNavigate), {capture: true})
    router.afterEach(to => {
        const pathname = routerBase(router) + to.path
        // the editor has no link of its own: leave the one it was opened from marked
        if (inDashboard(router, pathname) !== null) markActiveSidebarLink(pathname)
    })
}
