import {joinPaths} from '~/lib/utils/url_utility'
import {OC_PROJECT_VIEW_HOME, OC_PROJECT_VIEW_DRAFT_DEPLOYMENT} from '../../project_overview/router/constants'

// Named and addressed as in project_overview, whose page serves these on a page load
const blueprintBase = joinPaths(window.gon?.relative_url_root || '', '/:project+/-/overview')

export default [
    {
        name: OC_PROJECT_VIEW_DRAFT_DEPLOYMENT,
        path: `${blueprintBase}/deployment-drafts/:dashboard/:environment/:slug`,
        component: () => import('../pages/edit-draft.vue'),
    },
    {
        name: OC_PROJECT_VIEW_HOME,
        path: blueprintBase,
        // the dashboard only links to it
        component: {render: () => null},
        beforeEnter(to, _from, next) {
            window.location.href = to.fullPath
            next(false)
        },
    },
]
