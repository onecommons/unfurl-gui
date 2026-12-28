<script lang="ts">
import {defineComponent} from 'vue'
import { __ } from '~/locale';
import _ from 'lodash'
import { slugify, USER_HOME_PROJECT } from 'oc_vue_shared/util'
import {postGitlabEnvironmentForm, initUnfurlEnvironment, declareAvailableProviders} from 'oc_vue_shared/client_utils/environments'
import {projectPathToHomeRoute} from 'oc_vue_shared/client_utils/dashboard'
import {GlFormGroup, GlFormInput, GlDropdown, GlDropdownItem, GlDropdownDivider, GlFormCheckbox} from '@gitlab/ui'
import {DetectIcon, ErrorSmall} from 'oc_vue_shared/components/oc'
import {lookupCloudProviderAlias} from 'oc_vue_shared/util'
import {token} from 'oc_vue_shared/compat'
import {mapGetters, mapActions, mapMutations} from 'vuex'
import {lookupKey} from 'oc_vue_shared/storage-keys'


const LOCAL_DEV = 'Self-Hosted'

type Json = Record<string, any>
// an existing provider, offered by availableProviders
interface AvailableProvider {environment: Json, template: Json, source: 'connection' | 'instance'}
// a CLUSTER_PROVIDER_NAMES key, or an existing provider to copy
type CloudProviderChoice = string | AvailableProvider

const CLUSTER_PROVIDER_NAMES: Record<string, string> = {
    'Google Cloud Platform': 'gcp',
    'Amazon Web Services': 'aws',
    'Digital Ocean': 'DigitalOcean',
    'Azure': 'azure',
    'Kubernetes': 'k8s',
    [LOCAL_DEV]: ''
}

/*
 * hide azure behind dev setting
if(lookupKey('azureCloudProvider')) {
    CLUSTER_PROVIDER_NAMES['Azure'] = 'azure'
}
*/

// Providers whose template the dialog can write itself, because its type is all
// the template needs -- the rest is credentials, which their own panel collects.
// The others get theirs from the generic provider modal, which needs the user's
// inputs before it has anything to write.
const PROVIDER_TEMPLATE_AT_CREATION = ['Kubernetes', 'Digital Ocean', 'Azure', 'Google Cloud Platform', 'Amazon Web Services']

// gcp and aws get a dedicated setup panel on the environment page rather than
// the generic provider modal, so their query value names which one.
const DEDICATED_PROVIDER_PANELS = ['gcp', 'aws']

// How long to let the post-create export land before navigating on the seed.
// Covers the batch window plus proxy latency; past that the dialog should not
// keep the user waiting on a re-read that may never settle.
const ENVIRONMENT_REREAD_TIMEOUT_MS = 8000

export default defineComponent({
    components: {
        GlFormGroup,
        GlFormInput,
        GlDropdown,
        GlDropdownItem,
        GlDropdownDivider,
        GlFormCheckbox,
        DetectIcon,
        ErrorSmall
    },
    props: {
        cloudProvider: {
            type: String,
            required: false
        },
        allowAny: {
            type: Boolean,
            default: false
        }
    },
    emits: ['cloudProviderChange', 'environmentNameChange'],
    data() {
        return {
            environmentName: '',
            selectedCloudProvider: __('Select') as CloudProviderChoice,
            CLUSTER_PROVIDER_NAMES,
            token,
            nameStartsWithNumber: false,
            duplicateName: false,
            enableShowExistingProviders: true,
        }
    },
    computed: {
        ...mapGetters(['lookupEnvironment', 'getHomeProjectPath', 'availableProviders', 'hasCriticalErrors']),
        environmentsList() {
            const result = Object.keys(CLUSTER_PROVIDER_NAMES)

            if(this.allowAny) return result

            const cloudProviderName = lookupCloudProviderAlias(this.cloudProvider)

            //local dev not currently supported on other platforms
            //if(cloudProviderName) {
                return result.filter(envName => {
                    return lookupCloudProviderAlias(this.CLUSTER_PROVIDER_NAMES[envName]) == cloudProviderName
                })
            //}

            return result
        },
        action() {
            return `${window.origin}${projectPathToHomeRoute(this.getHomeProjectPath)}/-/environments`
        },
        filteredAvailableProviders() {
            return this.availableProviders.filter((provider: AvailableProvider) => {
                /*
                 * allow everything outside of gcp and aws
                if(provider.source == 'instance') return true
                if([lookupCloudProviderAlias('gcp'), lookupCloudProviderAlias('aws')].includes(provider.template.type)) return false

                return true
                */

                if([lookupCloudProviderAlias('gcp'), lookupCloudProviderAlias('aws')].includes(provider.template.type)) return false

                return provider.template.name == 'primary_provider'
            })
        },
        showExistingProviders() {
            return this.enableShowExistingProviders && this.filteredAvailableProviders?.length
        },
        // the CLUSTER_PROVIDER_NAMES key chosen, if one was rather than an existing provider
        selectedProviderName(): string | null {
            return typeof this.selectedCloudProvider == 'string'? this.selectedCloudProvider: null
        },
        currentType() {
            const choice = this.selectedCloudProvider
            return lookupCloudProviderAlias(typeof choice == 'string'? choice: choice.template?.type)
        },
        currentText() {
            return this.displayProvider(this.selectedCloudProvider) || this.selectedCloudProvider || __('Select')
        }
    },
    watch: {
        environmentName:  _.debounce(function(this: {checkEnvironmentName(): void}) { this.checkEnvironmentName() }, 100),
        selectedCloudProvider() {
            this.$emit('cloudProviderChange', this.selectedCloudProvider)
        }
    },
    methods: {
        ...mapActions(['environmentFromProvider', 'ocFetchEnvironments']),
        ...mapMutations(['createError', 'addProjectEnvironment']),

        checkEnvironmentName() {
            if(this.nameStartsWithNumber = (/^\d/).test(this.environmentName)) {
                this.$emit('environmentNameChange', '')
            } else if(this.duplicateName = !!this.lookupEnvironment(slugify(this.environmentName))) {
                this.$emit('environmentNameChange', '')
            } else {
                this.$emit('environmentNameChange', slugify(this.environmentName))
            }
        },

        async createEnvironmentWithoutCluster(instances={}) {
            const type = this.currentType
            // every provider listed there has a type
            const primary_provider = PROVIDER_TEMPLATE_AT_CREATION.includes(this.selectedProviderName ?? '') && type ? {
                name: 'primary_provider',
                type,
                __typename: 'ResourceTemplate'
            } : undefined

            try {
                const created = await initUnfurlEnvironment(
                    this.getHomeProjectPath,
                    {
                        name: slugify(this.environmentName),
                        primary_provider,
                        instances
                    }
                )
                // Nothing re-reads between here and the redirect: the store was
                // populated before this environment existed, and the page we go to
                // looks it up rather than fetching it. Seed it so the page can render,
                // then re-read -- the seed is write-shaped and lacks the resource
                // templates the page needs, which only the export supplies.
                this.addProjectEnvironment(created)
                // Bounded wait rather than fire-and-forget. The seed renders the
                // name and the provider row, but it carries no `repositories`, so
                // the page cannot resolve the provider's type and draws it with no
                // inputs until something reloads -- which is what users hit. Only
                // the export supplies that, so give it a moment to land.
                //
                // Still capped: this re-read does not always settle, and blocking
                // on it indefinitely strands the dialog with no error. On timeout
                // we navigate on the seed, which is the old behaviour.
                await Promise.race([
                    this.ocFetchEnvironments({fullPath: this.getHomeProjectPath})
                        .catch(e => console.error('ocFetchEnvironments', e)),
                    new Promise(resolve => setTimeout(resolve, ENVIRONMENT_REREAD_TIMEOUT_MS))
                ])
            } catch(e) {
                this.createError({
                    message: `Create environment: ${(e as Error).message}`,
                    context: {
                        primary_provider,
                        instances,
                        name: slugify(this.environmentName)
                    },
                    severity: 'critical',
                })

                return
            }

            await postGitlabEnvironmentForm();

            if(this.selectedCloudProvider != LOCAL_DEV && type) {
                await declareAvailableProviders(
                    this.getHomeProjectPath,
                    slugify(this.environmentName),
                    [type]
                )
            }
        },

        async beginEnvironmentCreation(_redirectTarget?: string) {
            let redirectTarget = _redirectTarget || window.location.pathname + window.location.search
            // rails is settings params weird
            if (!redirectTarget.includes('?')) redirectTarget += '?'

            sessionStorage['environmentFormEntries'] = JSON.stringify(Array.from((new FormData(this.$refs.form as HTMLFormElement)).entries()))
            sessionStorage['environmentFormAction'] = this.action

            const provider = this.selectedProviderName == null? undefined: CLUSTER_PROVIDER_NAMES[this.selectedProviderName]
            // what the environment is created as, so what to go to and preselect
            const createdName = slugify(this.environmentName)

            const selected = this.selectedCloudProvider
            if(typeof selected != 'string') {
                await postGitlabEnvironmentForm();
                await this.environmentFromProvider({newEnvironmentName: this.environmentName, provider: selected})

                // A caller that asked to be returned somewhere gets a real
                // navigation; everyone else goes to the environment just made,
                // in-app where the dashboard router can reach it. Reloading the
                // page the user was already on -- the old behaviour -- threw the
                // SPA away to end up where it started.
                if(_redirectTarget) {
                    window.location.href = redirectTarget
                    return
                }
                const createdRoute = `/-/environments/${createdName}`
                if(this.$router?.name == 'dashboard') {
                    this.$router.push(`${this.$router.dashboardBase}${createdRoute}`)
                } else {
                    window.location.href = `${projectPathToHomeRoute(this.getHomeProjectPath)}${createdRoute}`
                }
            } else {
                let instances
                if(provider == 'k8s') {
                    instances = {
                        "k8sDefaultIngressController": {
                            "type": "KubernetesIngressController",
                            "name": "k8sDefaultIngressController",
                            "title": "KubernetesIngressController",
                            "__typename": "ResourceTemplate",
                            "properties": [
                                {
                                    "name": "annotations",
                                    "value": {}
                                }
                            ],
                            "dependencies": []
                        }
                    }
                }
                await this.createEnvironmentWithoutCluster(instances)
                if(this.hasCriticalErrors) return
                // A bare `?provider` opens the generic provider modal; naming one
                // selects its own setup panel instead.
                //
                // The generic modal exists to collect inputs *before* there is a
                // template to write, so opening it for a provider whose template
                // we just created shows an empty dialog -- the environment page's
                // Edit button is where those inputs belong. Kubernetes is not an
                // exception despite creating an ingress instance too: the modal
                // filters its cards by `isProvider`, so the ingress is never in
                // it and the empty provider card is all that renders.
                const wroteTemplate = PROVIDER_TEMPLATE_AT_CREATION.includes(selected)
                const needsGenericModal = provider && !wroteTemplate
                const query = provider && DEDICATED_PROVIDER_PANELS.includes(provider)?
                    `?provider=${provider}`:
                    (needsGenericModal? '?provider': '')
                // Only when a caller asked to be returned somewhere -- that is a
                // cross-page hand-off (deploy-from-blueprint). The fallback to the
                // current URL meant "reload yourself", which the environment page
                // no longer needs now that it refetches in place.
                /*
                 * The return trip is only ever fired by a provider panel's save
                 * handler, so with no panel to open there is nothing to fire it:
                 * the target would sit in sessionStorage unread while the user
                 * waits on the environment page for a redirect that cannot come.
                 * That is every provider whose template is written at creation
                 * and has no dedicated panel -- Digital Ocean, Azure, Kubernetes.
                 *
                 * Nothing is left to collect in that case, so the hand-off is
                 * complete as soon as the environment exists. Go straight back,
                 * preselecting it the way onProviderSetupSaved would have.
                 */
                if(_redirectTarget && !query) {
                    sessionStorage['instantiate_env'] = createdName
                    sessionStorage['instantiate_provider'] = provider
                    window.location.href = redirectTarget
                    return
                }

                if(_redirectTarget) sessionStorage['redirectOnProviderSaved'] = redirectTarget

                const environmentRoute = `/-/environments/${createdName}${query}`
                // A reload here discards the whole SPA to reach a route the dashboard
                // router already declares. Only that app has it: this dialog is also
                // mounted in project_overview, which cannot route into an app that
                // isn't mounted, so that case still needs a full navigation.
                if(this.$router?.name == 'dashboard') {
                    this.$router.push(`${this.$router.dashboardBase}${environmentRoute}`)
                } else {
                    window.location.href = `${projectPathToHomeRoute(this.getHomeProjectPath)}${environmentRoute}`
                }
            }
        },
        displayProvider(provider: CloudProviderChoice) {
            if(typeof provider == 'string') return undefined
            return provider?.template?.name == 'primary_provider' && provider?.source == 'connection'? provider?.environment?.name: provider?.template?.name
        },
        slugify
    },
    mounted() {
        if(this.environmentsList.length == 1) {
            this.selectedCloudProvider = this.environmentsList[0]
        }
    }
})
</script>
<template>

    <div>
        <gl-form-group
            label="Environment Name"
            class="col-md-4 align_left"
            >
            <gl-form-input
                data-testid="environment-name-input"
                v-model="environmentName"
                type="text"
                />
            <error-small :condition="duplicateName">
                {{__('Environment name is taken')}}
            </error-small>
            <error-small :condition="nameStartsWithNumber">
                {{__('Environment names cannot begin with a number')}}
            </error-small>
        </gl-form-group>

        <gl-form-group
            label="Cloud Provider"
            class="col-md-8 align_left"
            >
                <div class="dropdown-parent">
                    <gl-dropdown data-testid="cloud-provider-dropdown">
                        <template v-if="filteredAvailableProviders.length > 0" #header>
                            <div>
                                <gl-form-checkbox v-model="enableShowExistingProviders" style="margin: 0 1rem;">Show existing providers</gl-form-checkbox>
                                <gl-dropdown-divider />
                            </div>
                        </template>
                        <template #button-text>
                            <div style="display: flex; align-items: center;"> <detect-icon class="gl-mr-3" :type="currentType" no-default/>{{currentText}} </div>
                        </template>
                        <gl-dropdown-item :data-testid="`env-option-${CLUSTER_PROVIDER_NAMES[env] || env.replace(/\s+/g, '')}`" :key="env" v-for="env in environmentsList" @click="selectedCloudProvider = env">
                            <div style="display: flex; align-items: center;"> <detect-icon class="gl-mr-3" :type="env"/><div style="white-space: pre">{{env}}</div> </div>
                        </gl-dropdown-item>
                        <div v-if="showExistingProviders">
                            <gl-dropdown-divider />
                            <gl-dropdown-item @click="selectedCloudProvider = provider" :key="`${provider.template.name}.${provider.environment.name}`" v-for="provider in filteredAvailableProviders">
                                <div style="display: flex; align-items: center;">
                                    <detect-icon class="gl-mr-3" :type="provider.template.type"/>
                                    <div style="white-space: pre">{{displayProvider(provider)}}</div>
                                </div>
                            </gl-dropdown-item>
                        </div>
                    </gl-dropdown>
                </div>
        </gl-form-group>
        <form class="gl-hidden" ref="form" method="POST" :action="action">
            <input name="authenticity_token" :value="token">
            <input name="environment[name]" :value="slugify(environmentName)">
            <input v-if="currentType" name="environment[external_url]" :value="`http://localhost/${currentType}`">
        </form>
    </div>
</template>
<style scoped>

.dropdown-parent :deep(ul) { width: unset; }
</style>
