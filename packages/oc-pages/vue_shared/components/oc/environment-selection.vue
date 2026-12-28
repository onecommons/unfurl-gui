<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {GlDropdown, GlDropdownItem, GlDropdownDivider} from '@gitlab/ui'
import {ErrorSmall, DetectIcon} from 'oc_vue_shared/components/oc'
import {lookupCloudProviderAlias} from 'oc_vue_shared/util'
import {mapGetters, mapActions} from 'vuex'

const DEPLOY_INTO_ENV_MIN_ACCESS = 30

let GLOBAL_providersLoaded = false

export default defineComponent({
    name: 'EnvironmentSelection',
    // MODE 3 and modelValue are one change: @vue/compat rewrites modelValue
    // back to value for any component still in MODE 2, so a component cannot
    // move to the Vue 3 v-model contract on its own. Callers keep v-model.
    compatConfig: {MODE: 3, COMPONENT_V_MODEL: false},
    emits: ['update:modelValue', 'createNewEnvironment'],
    props: {
        provider: String,
        error: String,
        // an environment, or its name (deployment-index-table's clone dialog)
        modelValue: [Object, String] as PropType<Record<string, any> | string | null>,
        environmentCreation: Boolean,
    },
    data() {return {}},
    components: {
        GlDropdown,
        GlDropdownItem,
        GlDropdownDivider,
        ErrorSmall,
        DetectIcon,
    },
    watch: {
        env: {
            immediate: true,
            handler(env) {
                this.$emit('update:modelValue', env)
            }
        }
    },
    methods: {
        ...mapActions(['loadAdditionalProviders'])
    },
    computed: {
        ...mapGetters([ 'lookupEnvironment', 'getMatchingEnvironments', 'getHomeProjectPath', 'additionalDashboardProviders' ]),
        matchingEnvironments() {
            return this.getMatchingEnvironments(this.provider).filter((env: Record<string, any>) => env._dashboard == this.getHomeProjectPath)
        },
        externalEnvironments(): Record<string, any>[] {
            const provider = lookupCloudProviderAlias(this.provider)
            // nothing is recorded in GitLab for a generic environment
            const matches = (recorded: string[] | null) => provider?
                !!recorded?.some(type => lookupCloudProviderAlias(type) == provider):
                !recorded?.some(Boolean)

            return (this.additionalDashboardProviders || [])
                .flatMap((dash: Record<string, any>) => Object.entries(dash.providersByEnvironment as Record<string, string[] | null>)
                    .filter(([_name, recorded]) => matches(recorded))
                    .map(([name]) => ({name, _dashboard: dash.fullPath, type: dash.primaryProviderFor(name)}))
                )
        },
        env() {
            let result
            if(typeof this.modelValue == 'string') {
                result = this.lookupEnvironment(this.modelValue)
            } else {
                result = this.modelValue
            }

            if(result?.name && this.matchingEnvironments.concat(this.externalEnvironments).some((env: Record<string, any>) => env.name == result.name)) {
                return result
            }

            return null
        }
    },
    async beforeMount() {
        if(window.gon.unfurl_gui) return
        if(!GLOBAL_providersLoaded) {
            await this.loadAdditionalProviders({accessLevel: DEPLOY_INTO_ENV_MIN_ACCESS})
        }
        GLOBAL_providersLoaded = true
    }
})

</script>
<template>
    <div class="dropdown-parent">
        <gl-dropdown v-if="environmentCreation || matchingEnvironments.length > 0" data-testid="deployment-environment-select" ref="dropdown">
            <template #button-text>
                <span class="gl-flex gl-items-center" style="line-height: 1.1">
                    <!-- detect icon for thin copy of env -->
                    <detect-icon v-if="env && env.type" class="gl-mr-3" no-default :type="env.type" />
                    <!-- detect icon loaded env -->
                    <detect-icon v-else-if="env" class="gl-mr-3" no-default :env="env" />

                    <span>{{(env && env.name) || __("Select")}}</span>
                </span>
            </template>

            <div v-if="matchingEnvironments.length + externalEnvironments.length > 0">
                <gl-dropdown-item :data-testid="`deployment-environment-selection-${env.name}`" v-for="env in matchingEnvironments" @click="$emit('update:modelValue', env)" :key="env.name">
                    <div class="gl-flex gl-items-center"><detect-icon class="gl-mr-3" :env="env" />{{ env.name }}</div>
                </gl-dropdown-item>
                <gl-dropdown-item :data-testid="`deployment-environment-selection-${env._dashboard}/${env.name}`" v-for="env in externalEnvironments" @click="$emit('update:modelValue', env)" :key="env._dashboard + '/' + env.name">
                    <div class="gl-flex gl-items-center"><detect-icon class="gl-mr-3" :type="env.type" />{{ env._dashboard }} <br> {{ env.name }}</div>
                </gl-dropdown-item>

                <gl-dropdown-divider v-if="environmentCreation" />
            </div>
            <gl-dropdown-item class="disabled" v-if="environmentCreation" @click="$emit('createNewEnvironment')">
                <div style="white-space: pre">{{ __("Create new environment") }}</div>
            </gl-dropdown-item>
        </gl-dropdown>
        <div v-else>No environments are available.</div>
        <error-small :message="error"/>
    </div>
</template>
