<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import * as routes from '../../router/constants'
import {mapGetters, mapMutations} from 'vuex'
import {DetectIcon} from 'oc_vue_shared/components/oc'
import {fetchDashboardProviders} from 'oc_vue_shared/client_utils/environments'
import {projectPathToHomeRoute} from 'oc_vue_shared/client_utils/dashboard'
import DashboardRouterLink from '../dashboard-router-link.vue'
export default defineComponent({
    components: { DetectIcon, DashboardRouterLink },
    props: {
        // null when a merge request names an environment that does not exist
        environment: Object as PropType<Record<string, any> | null>,
        noRouter: {type: Boolean, default: false}
    },
    data() {
        return {routes, recordedPrimaryProvider: null as string | null}
    },
    computed: {
        ...mapGetters(['getHomeProjectPath']),
        destination() {
            if((this.$props?.environment?.name ?? 'defaults') == 'defaults') return undefined
            return this.noRouter ?
                `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/environments/${this.$props?.environment?.name}` :
                {to: {name: routes.OC_DASHBOARD_ENVIRONMENTS, params: {name: this.$props?.environment?.name}}}
        },
        primaryProvider() {
            return this.environment?.primary_provider?.type || this.recordedPrimaryProvider
        }
    },
    methods: {
        ...mapMutations(['createError'])
    },
    watch: {
        environment: {
            immediate: true,
            async handler() {
                if(this.environment && !this.environment.primary_provider) {
                    let providers
                    try {
                        const dashboardProviders = await fetchDashboardProviders(this.getHomeProjectPath)
                        if(!dashboardProviders) throw new Error(`no providers found for ${this.getHomeProjectPath}`)
                        providers = dashboardProviders.providersByEnvironment[this.environment.name]
                    } catch(e) {
                        if(!window.gon.unfurl_gui)
                            this.createError({
                                message: `Your environment is missing information: ${(e as Error).message}`,
                                context: {
                                    environment: this.environment.name,
                                },
                                severity: 'major'
                            })
                    }

                    this.recordedPrimaryProvider = providers?.[0] ?? null
                }
            }
        }
    }
})
</script>
<template>
    <dashboard-router-link v-if="environment" :noRouter="noRouter" :href="destination">
        <div class="status-item font-weight-bold">
            <detect-icon :size="20" v-if="primaryProvider" :type="primaryProvider"/>
            <div class="gl-ml-2 environment-name" :title="environment.name">{{environment.name}}</div>
        </div>
    </dashboard-router-link>
</template>
<style scoped>
.status-item {
    display: flex;
    align-items: center;
}
/* An environment name is user-chosen and can be arbitrarily long. Without a cap
   it sets this column's width, pushes the table past the limit-container-width
   panel it sits in, and the overflow clips the controls at the far right -- so
   a long name elsewhere in the row made a button unreachable. Full name stays
   available as the title. */
.environment-name {
    max-width: 10em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
