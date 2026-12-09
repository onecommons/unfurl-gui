<script lang="ts">
import {defineComponent} from 'vue'
import {mapActions, mapMutations, mapGetters} from 'vuex'
import {notFoundError} from 'oc_vue_shared/client_utils/error'
import {GlLoadingIcon, GlModal} from '@gitlab/ui'
import {LocalDeploy} from 'oc_vue_shared/components/oc'
import DashboardDeployDialog from './components/dashboard-deploy-dialog.vue'

export function pollableDashboardItem(item: {deployment?: unknown, environment?: unknown} | null | undefined) {
    return Boolean(item?.deployment && item?.environment)
}

export default defineComponent({
    name: 'Dashboard',
    data() {return {isLoaded: false, doNotRender: false, standalone: !!window.gon.unfurl_gui}},
    components: {GlLoadingIcon, GlModal, LocalDeploy, DashboardDeployDialog},
    methods: {
        ...mapActions([
            'loadDashboard',
            'handleResize',
            'populateJobsList',
            'populateDeploymentItems',
            'populateCurrentUser',
            'populateDashboardProject',
            'fetchMergeRequests',
            'deployInto',
            'createFlash',
            'addUrlPoll'
        ]),
        ...mapMutations([
            'setCurrentNamespace',
            'setDashboardName',
            'initUserSettings',
            'createError',
        ])
    },
    computed: {
        ...mapGetters([
            'isDashboardLoaded',
            'getDashboardItems',
            'getHomeProjectPath',
            'getUsername',
        ]),
        cloneInstructions: {
            get() {
                return this.$route.hash == '#clone-instructions'
            },
            set(val: boolean) {
                if(!val) {
                    this.$router.replace({...this.$route, hash: ''})
                } else {
                    this.$router.replace({...this.$route, hash: '#clone-instructions'})
                }
            }
        }
    },
    async mounted() {
        this.initUserSettings({username: this.getUsername})

        // the vue3compat router moves `base` into the history; options.base stays unset
        const pathComponents = this.$router.options.history.base.split('/').filter(s => s);
        const currentNamespace = pathComponents.slice(0, -1).join('/')

        if(!window.gon.home_project) {
            this.setCurrentNamespace(currentNamespace);
            this.setDashboardName(pathComponents.at(-1))
        }

        this.populateCurrentUser()
        this.populateDashboardProject()



        try {
            await this.loadDashboard()
        } catch(e) {
            if(currentNamespace != this.getUsername) {
                notFoundError()
                console.error('displaying 404 for ', e)
            } else {
                throw(e)
            }
        }

        this.fetchMergeRequests() // not awaiting

        // drawn without the jobs, which need the deploy paths loadDashboard just
        // read, and filled in when they arrive
        await this.populateDeploymentItems(this.getDashboardItems)
        const jobsLoaded = this.populateJobsList()
            .then(() => this.populateDeploymentItems(this.getDashboardItems))
            .catch(e => console.error('populateJobsList', e))

        if(!window.gon.unfurl_gui) {
            // an environment with nothing deployed still gets a row, and there
            // is no url to poll for one of those
            for(const {environment, deployment} of this.getDashboardItems.filter(pollableDashboardItem)) {
                // unawaited, so a rejection here escapes as an unhandled error
                // and rspack's dev server raises an overlay over the whole page
                this.addUrlPoll({deployment, environment})
                    .catch(e => console.error('addUrlPoll', deployment?.name, e))
            }
        }

        this.handleResize()

        const flash = sessionStorage['oc_flash']
        if(flash) {
            this.createFlash(JSON.parse(flash))
            delete sessionStorage['oc_flash']
        }


        if(sessionStorage['trigger-deployment']) {
            await jobsLoaded
            // we need to await this because our updates all have a shared global state
            // the user can potentially initiate other update operations while one or more of this trigger's subrequests are in flight
            // outside the try: the catch reports it
            let context
            try {
                context = JSON.parse(sessionStorage['trigger-deployment'])
                await this.deployInto(context)
                delete sessionStorage['trigger-deployment']
            } catch(e) {
                this.createError({
                    message: `Failed to trigger queued deployment: ${(e as Error).message}`,
                    context,
                })
            }
        }

        this.isLoaded = true
    }
})
</script>
<template>
    <div>
        <gl-modal
            modal-id="CloneInstructions"
            v-model="cloneInstructions"
            title="Clone this dashboard locally with Unfurl"
        >
            <local-deploy
                instruction="Run the following shell commands to clone or sync to a local repository:"
            />
        </gl-modal>
        <oc-experimental-settings-indicator />
        <oc-unfurl-gui-errors />
        <gl-loading-icon v-if="!isLoaded" label="Loading" size="lg" style="margin-top: 5em;" />
        <router-view v-else-if="!doNotRender"/>
        <dashboard-deploy-dialog v-if="standalone" />
    </div>
</template>
