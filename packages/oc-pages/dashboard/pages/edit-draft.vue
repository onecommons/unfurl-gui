<script lang="ts">
import {defineComponent} from 'vue'
import {mapActions, mapGetters, mapMutations} from 'vuex'
import {GlLoadingIcon} from '@gitlab/ui'
import type {NavigationGuardNext, RouteLocationNormalized} from '@gitlab/vue-router-vue3'
import {hideLastFlash} from 'oc_vue_shared/client_utils/oc-flash'
import TemplatesPage from '../../project_overview/pages/templates/index.vue'
import project from '../../project_overview/store/modules/project'
import {fetchBlueprintGlobals} from '../blueprint-globals'

/** The blueprint page's deployment editor. Does what that page's main.vue does for it. */
export default defineComponent({
    name: 'EditDraft',
    components: {GlLoadingIcon, TemplatesPage},
    beforeRouteLeave(to: RouteLocationNormalized, _from: RouteLocationNormalized, next: NavigationGuardNext) {
        // what is still loading would be written over the next page's data
        if(!this.ready || (this.$refs.editor as {activeSkeleton: boolean} | undefined)?.activeSkeleton) {
            window.location.href = to.fullPath
            next(false)
            return
        }
        next()
    },
    data() {
        return {ready: false}
    },
    computed: {
        ...mapGetters(['getHomeProjectPath', 'getDeploymentDictionary', 'lookupDeployPath']),
    },
    async created() {
        // only while editing: the dashboard's other pages look for its actions to tell whether they are the editor
        this.$store.registerModule('project', project)
        this.resetProjectState()

        const {project: segments, environment: environmentName, slug: deploymentName} = this.$route.params
        const projectPath = (segments as string[]).join('/')
        const globals = await fetchBlueprintGlobals(projectPath)
        // moved, renamed or unreadable: only the server knows what to edit
        if(globals?.projectPath != projectPath) {
            window.location.reload()
            return
        }
        this.syncGlobalVars(globals)
        this.prefetchProject({projectPath, blueprintPath: this.$route.query.blueprintPath, branch: this.$route.query.bprev})

        if(this.lookupDeployPath(deploymentName, environmentName) && !this.getDeploymentDictionary(deploymentName, environmentName)) {
            await this.fetchDeployment({projectPath: this.getHomeProjectPath, setCurrentBranch: true, deploymentName, environmentName})
        }
        this.ready = true
    },
    unmounted() {
        // what the next save would otherwise be written to
        this.resetStagedChanges()
        hideLastFlash()
        this.$store.unregisterModule('project')
    },
    methods: {
        ...mapActions(['syncGlobalVars', 'prefetchProject', 'fetchDeployment']),
        ...mapMutations(['resetProjectState', 'resetStagedChanges']),
    },
})
</script>
<template>
    <!-- the id its styles are under, as on the blueprint's page -->
    <div id="OcAppDeployments" class="edit-draft">
        <templates-page v-if="ready" ref="editor" />
        <gl-loading-icon v-else label="Loading" size="lg" style="margin-top: 5em;" />
    </div>
</template>
<style scoped>
/* that page's width, less its container's padding */
.edit-draft {
    max-width: calc(min(1100px, max(60vw, 990px)) - 24px);
    margin: 0 auto;
}
</style>
