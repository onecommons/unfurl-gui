<script lang="ts">
import {defineComponent} from 'vue'
import {mapGetters} from 'vuex'
import {DetectIcon} from 'oc_vue_shared/components/oc'
import {GlBadge, GlPopover} from '@gitlab/ui'
import {projectPathToHomeRoute} from 'oc_vue_shared/client_utils/dashboard'

export default defineComponent({
    name: 'ImportLink',
    props: {
        card: {type: Object, required: true}
    },
    components: {
        DetectIcon,
        GlBadge,
        GlPopover
    },
    computed: {
        ...mapGetters(['getHomeProjectPath', 'lookupDeployment', 'lookupDeployPath', 'allDeploymentPaths']),
        popoverId() {
            return `import-link-${this.card.name}`.replace(/[^\w-]/g, '-')
        },
        split() {
            return this.card.name.split('__').filter((s: string) => s)
        },
        environmentName() { return this.split[0] },
        deploymentName() { return this.split[1] },
        resourceName() { return this.split[2] },
        deployment() {
            return this.lookupDeployment(this.deploymentName, this.environmentName)
        },
        deploymentTitle() {
            return this.deployment?.title || this.deploymentName
        },
        deploymentLink() {
           return `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/deployments/${this.environmentName}/${this.deploymentName}#${this.resourceName}`
        },
        environmentLink() {
            return `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/environments/${this.environmentName}`
        },
        show() {
            // only a shared instance's __<environment>__<deployment>__<resource> name says
            // where it's from; another project's ensemble has no deployment page here
            return !!(this.card?.imported && this.resourceName && this.allDeploymentPaths &&
                this.lookupDeployPath(this.deploymentName, this.environmentName))
        }
    }
})

</script>
<template>
    <gl-badge size="md" v-if="show">

        <a style="color: inherit; display: contents;" :href="deploymentLink" target="blank"><detect-icon :size="16" name="connected" /></a>
        <div :id="popoverId" data-testid="import-link-trigger" class="gl-ml-2">Shared</div>
        <!-- the content carries links, so it has to stay reachable: a popover,
             not a tooltip -->
        <gl-popover :target="popoverId" triggers="hover focus" placement="top">
            Shared from <a class="inverted-link" target="_blank" :href="deploymentLink">{{deploymentTitle}}</a> in <a class="inverted-link" target="_blank" :href="environmentLink">{{environmentName}}</a>
        </gl-popover>

    </gl-badge>


</template>
<style scoped>
.inverted-link {
    filter: invert(1) hue-rotate(180deg);
}

</style>
