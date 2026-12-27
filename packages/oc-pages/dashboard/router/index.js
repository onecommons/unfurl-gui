import VueRouter from 'vue-router';
import {baseRouteNaive} from './base-route';
import routes from './routes';
import editorRoutes from './editor-routes';
import { PageNotFound } from 'oc_vue_shared/components/oc'

// store is passed in rather than reached through router.app: router.app does
// not exist in vue-router 4, and it couples the router to whichever root
// instance registered first
export default function createRouter(store) {
    const dashboardBase = baseRouteNaive(window.location.pathname).replace(/\/$/, '')

    const router = new VueRouter({
        mode: 'history',
        // not the dashboard's own path: the editor's address is under its blueprint
        base: '/',
        routes: [
            ...routes.map(route => ({...route, path: dashboardBase + route.path})),
            ...editorRoutes,
            { path: "*", component: PageNotFound },
        ],
    });


    router.name = 'dashboard'
    router.dashboardBase = dashboardBase

    router.beforeEach((to, from, next) => {
        if(typeof store?.getters?.getRouterHook == 'function') {
            store.getters.getRouterHook(to, from, next)
        }
        else next()

    })
    

    return router;
}
