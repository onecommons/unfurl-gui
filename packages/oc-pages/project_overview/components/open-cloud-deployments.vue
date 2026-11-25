<script lang="ts">
import {defineComponent} from 'vue'
import {mapGetters} from 'vuex'
import TableComponent from 'oc_vue_shared/components/oc/table.vue'
import {DetectIcon} from 'oc_vue_shared/components/oc'
import {lookupCloudProviderAlias, cloudProviderFriendlyName} from 'oc_vue_shared/util'
import type {OpenCloudDeployment} from '../open-cloud-deployments'

export default defineComponent({
    name: 'OpenCloudDeployments',
    fields: [
        {key: 'cloud',  label: 'Cloud'},
        {key: 'testbed', label: 'Testbed Projects', s: 'Testbed', groupBy: (i: Record<string, any>) => i.testbed.url},
        {key: 'deployment', label: 'Deployments', s: 'Deployment', groupBy: (i: Record<string, any>) => i.deployment.url},
        {key: 'publicUrl', label: 'Public URL'},
    ],
    components: {TableComponent, DetectIcon},
    methods: {cloudProviderFriendlyName},
    computed: {
        ...mapGetters(['openCloudDeployments']),
        items() {
            return this.openCloudDeployments.map((deployment: OpenCloudDeployment) => ({
                ...deployment,
                cloud: deployment.cloud && lookupCloudProviderAlias(deployment.cloud) || deployment.cloud,
            }))
        },
    }
})
</script>
<template>
    <table-component no-margin hide-filter :use-collapse-all="false" :fields="$options.fields" :items="items">
        <template #cloud$head>
            <span class="gl-ml-6">Cloud</span>
        </template>
        <template #deployment="scope">
            <div>
                <a target="blank" :href="scope.item.deployment.url">{{scope.item.deployment.name}}</a>
            </div>
        </template>
        <template #cloud="scope">
            <div v-if="scope.item.cloud" class="gl-flex gl-items-center gl-ml-6">
                <detect-icon :size="20" :name="scope.item.cloud" />
                <div class="gl-ml-2"> {{cloudProviderFriendlyName(scope.item.cloud) || scope.item.cloud}} </div>
            </div>
            <div v-else class="gl-ml-6">Self-hosted</div>
        </template>
        <template #publicUrl="scope">
            <div>
                <a v-if="scope.item.publicUrl" target="_blank" rel="noopener noreferrer" :href="scope.item.publicUrl">{{scope.item.publicUrl}}</a>
            </div>
        </template>
        <template #testbed="scope">
            <div>
                <a target="blank" :href="scope.item.testbed.url">{{scope.item.testbed.name}}</a>
            </div>
        </template>
    </table-component>

</template>
