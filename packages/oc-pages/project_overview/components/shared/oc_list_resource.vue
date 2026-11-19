<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {  GlFormRadio, GlIcon } from '@gitlab/ui';
import OcListResourceIcon from './oc_list_resource/icon.vue';
import { __ } from '~/locale';
import {lookupCloudProviderAlias} from 'oc_vue_shared/util'
import {mapGetters, mapActions} from 'vuex';

const CLOUD_PROVIDER_NAMES = {
    [lookupCloudProviderAlias('gcp') as string]: __('Google Cloud Platform'),
    [lookupCloudProviderAlias('aws') as string]: __('Amazon Web Services'),
    [lookupCloudProviderAlias('azure') as string]: __('Azure'),
    [lookupCloudProviderAlias('k8s') as string]: __('Kubernetes')
}

export default defineComponent({
    name: 'OcListResource',
    components: {
        GlFormRadio,
        GlIcon,
        OcListResourceIcon,
    },

    data() {
        return {ready: true}
    },

    // Stays on the Vue 2 v-model contract (value/input). Moving this one
    // component to modelValue with COMPONENT_V_MODEL: false silently severed
    // it from its callers: the child's setter still ran and emitted, and the
    // parent's `selected` never changed, because the parent compiles v-model
    // under the global MODE 2. Both sides have to move together.
    compatConfig: {MODE: 3},
    emits: ['input'],
    props: {
        validResourceTypes: {
          type: Array as PropType<any[]>,
          required: true
        },
        value: {
            type: [Object, String],
            required: false,
            default: () => ''
        },
        resourceType: {
            type: String,
            required: false
        }
    },

    computed: {
        selectedVal: {
            get() {
                return this.value;
            },
            set(val: string | Record<string, any>) {
                this.$emit("input", val);
            }
        },

        ...mapGetters([
            'isMobileLayout',
            'resolveResourceTypeFromAny'
        ]),
        cloudProviderMappings() {
            const result = []
            for(const type of this.validResourceTypes) {
                let cloud = ''
                if(type.implementation_requirements) {
                    for(const implRequirement of type.implementation_requirements) {
                        cloud = CLOUD_PROVIDER_NAMES[lookupCloudProviderAlias(implRequirement) as string] || ''
                        if(cloud) break
                    }
                }
                result.push(cloud)
            }
            return result
        }
    },
    methods: {
        description(resource: Record<string, any>) {
            return resource.description || this.resolveResourceTypeFromAny(resource?.type)?.description
        },
        iconProps(resource: Record<string, any>) {
            const type = resource?.type ? this.resolveResourceTypeFromAny(resource?.type) : resource
            return {
                type,
                badge: type?.badge,
                alt: resource.name
            }

        },
        ...mapActions(['fetchDeploymentIfNeeded'])
    },
    watch: {
        validResourceTypes: {
            immediate: true,
            // this works well, but is a weird place to be loading state on demand
            async handler(val) {
                this.ready = false
                if(!val) return
                const promises = val.map((typeOrTemplate: Record<string, any>) => {
                    // a cloudmap service imports from another project's ensemble, with nothing here to fetch
                    if(typeOrTemplate?.imported && !typeOrTemplate._cloudmap) {
                        return this.fetchDeploymentIfNeeded(typeOrTemplate)
                    }
                })

                await Promise.all(promises)

                this.ready = true
            }
        }
    }
});
</script>
<template>
    <div v-if="ready" class="ci-table" role="grid">
        <div
            v-for="(resource) in validResourceTypes.filter(r => !!r)"
            :key="resource._cloudmap?.service || resource.name"
            class="gl-responsive-table-row oc_table_row"
        >
            <div class="table-section oc-table-section section-wrap gl-truncate section-30 align_left gl-flex gl-pl-2">
                <gl-form-radio name="platform" v-model="selectedVal" :value="resource" class="gl-mt-4" />
                <div :data-testid="`resource-selection-${resource._localName || resource.name}`" @click="selectedVal = resource" class="modal-label gl-flex gl-justify-center gl-flex-col">
                    <div class="gl-flex">
                        <oc-list-resource-icon v-bind="iconProps(resource)"/>
                        <span class=" title">{{ resource.title || resource.name }}</span>
                    </div>
                </div>
            </div>
            <!--div class="table-section oc-table-section section-wrap gl-truncate section-20 gl-text-center"> {{ cloudProviderMappings[idx] }} </div>
            <div class="table-section oc-table-section section-wrap gl-truncate section-20 gl-text-center"> {{ resourceType }} </div-->
            <div class="table-section oc-table-section section-wrap gl-truncate section-60 align_left gl-flex gl-pl-2">
                <span class=" oc_resource-type"><oc-markdown-view :content="description(resource)" /></span>
            </div>
            <div v-if="resource.details_url" class="table-section oc-table-section section-wrap gl-truncate section-10 gl-text-center">
                <span  class=" oc_resource-details">
                    <a :href="resource.details_url" rel="noopener noreferrer" target="_blank">
                        {{ __('Details') }}
                        <gl-icon :size="14" name="external-link" />
                    </a>
                </span>
            </div>
        </div>
    </div>
</template>
<style scoped>
.modal-label {
    cursor: pointer
}
span {
    display: flex;
    align-items: center;
}
</style>
