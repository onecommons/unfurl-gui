<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import { GlModalDirective, GlFormGroup, GlFormInput, GlFormRadio } from '@gitlab/ui';
import { mapGetters, mapActions } from 'vuex';
import _ from 'lodash'
import { __ } from '~/locale';
import EnvironmentCreationDialog from '../../../project_overview/components/environment-creation-dialog.vue'
import { EnvironmentSelection } from 'oc_vue_shared/components/oc'
import { slugify } from 'oc_vue_shared/util'
import { lookupCloudProviderShortName } from 'oc_vue_shared/util'
import { fetchCurrentTag, fetchBranches } from 'oc_vue_shared/client_utils/projects'
import { queryParamVar } from 'oc_vue_shared/util'
import {homeProjectDefaultBranch} from 'oc_vue_shared/mixins/default-branch'
import * as overview_routes from '../../../project_overview/router/constants'
import { openEditor } from '../../../project_overview/router/open-editor'
import { openEditorInDashboard } from '../../../dashboard/router/open-editor'

const standalone = window.gon.unfurl_gui

type Json = Record<string, any>
// a repository tag as the API returns it
interface Tag {name: string, commit?: {id: string}}

export default defineComponent({
    name: 'BaseDeployDialog',
    mixins: [homeProjectDefaultBranch],
    components: {
        EnvironmentSelection,
        GlFormGroup,
        GlFormInput,
        GlFormRadio,
        EnvironmentCreationDialog,
    },
    props: {
        // null while a ?ts= reload waits for its blueprint to load
        templateSelected: {
            type: Object as PropType<Json | null>,
            default: (): Json => ({})
        },
        instantiateAs: {
            default: () => 'deployment-draft'
        },
        forceEnvCreation: Boolean,
        projectPath: String,
        applicationBlueprint: Object as PropType<Json | null>
    },
    emits: ['completionStatusSet'],
    directives: {
        GlModal: GlModalDirective,
    },
    data() {
        return {
            projectSlugName: null,
            selectedEnvironment: null as Json | null,
            creatingEnvironment: false,
            createEnvironmentName: '',
            createEnvironmentProvider: '',
            currentTag: null as Tag | null,
            mainBranchCommitId: null as string | null | undefined,
            userSpecifiedDeploymentName: !!this.$route.query.fn, // hopefully we'll consider it to be user modified if they were redirected
            standalone
        }
    },
    computed: {
        ...queryParamVar('ts'),
        ...queryParamVar('fn'),
        ...queryParamVar('bprev'),
        ...queryParamVar('env'),

        deployDialogError() {
            if (this.instantiateAs == 'deployment-draft') {
                const environment = this.selectedEnvironment ?? null
                const fn = this.fn
                if (environment && fn && this.lookupDeploymentOrDraft(slugify(fn), environment)) {
                    return `'${fn.trim()}' already exists in environment '${environment.name}'`
                }
            }
            return undefined
        },
        ...mapGetters([
            'getNextDefaultDeploymentName',
            'environmentsAreReady',
            'lookupEnvironment',
            'getMatchingEnvironments',
            'getDefaultEnvironmentName',
            'lookupDeploymentOrDraft',
            'lookupEnvironment',
            'getHomeProjectPath',
            'getLastUsedEnvironment',
            'getUsername',
        ]),

        mainAtLastest() {
            if (!this.mainBranchCommitId || !this.currentTag?.commit?.id) return false

            return this.mainBranchCommitId == this.currentTag.commit.id
        },

        shouldProvideVersionSelection() {
            if (!this.currentTag) return false
            if (!this.mainBranchCommitId) return false
            if (this.mainAtLastest) return false

            return true
        },

        _projectPath() {
            return this.projectPath || this.$projectGlobal?.projectPath
        },

        isIncomplete() {
            if(this.creatingEnvironment) {
                return !(this.createEnvironmentProvider && this.createEnvironmentName)
            }
            if(this.deployDialogError) return true
            if(!this.fn) return true
            if(this.instantiateAs != 'template' && !this.selectedEnvironment) return true

            return false
        },

        environmentSelectionFromUrl() {
            if(!this.environmentsAreReady) return null
            if(!this.env) return null

            return this.lookupEnvironment(this.env)
        }
    },
    watch: {
        selectedEnvironment(environment: Json | null) {
            // elsewhere the editor opens in a new page
            if(environment && this.$router.name == 'overview' && this.instantiateAs == 'deployment-draft') {
                this.prefetchEditor({projectPath: this._projectPath, environmentName: environment.name})
            }
        },
        templateSelected: {
            immediate: true,
            handler (val: Json | null) {
                if(!val) return
                this.ts = val.name
                if (this.userSpecifiedDeploymentName) return
                if (val && this.instantiateAs == 'deployment-draft') {
                    this.fn = this.getNextDefaultDeploymentName(
                        this.applicationBlueprint?.title + ' ' + lookupCloudProviderShortName(val.cloud)
                    )
                }
                else this.fn = ''
            }

        },

        currentTag(currentTag) {
            if (!currentTag) return
            if (!this.bprev) {
                this.bprev = currentTag.name
            }
        },

        isIncomplete: {
            immediate: true,
            handler(val) {
                this.$emit('completionStatusSet', !val)
            }
        },

        environmentSelectionFromUrl: {
            immediate: true,
            handler() {
                if(!this.selectedEnvironment && this.environmentSelectionFromUrl) {
                    this.selectedEnvironment = this.environmentSelectionFromUrl
                }
            }
        }
    },
    methods: {
        ...mapActions(['updateLastUsedEnvironment', 'prefetchEditor']),
        async redirectToTemplateEditor() {
            const query = {...this.$route.query, tn: this.$route.query.ts}
            const dashboardPath = this.selectedEnvironment?._dashboard || this.getHomeProjectPath
            const dashboard = encodeURIComponent(dashboardPath)
            const page = this.instantiateAs == 'deployment-draft'?
                overview_routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT:
                overview_routes.OC_PROJECT_VIEW_CREATE_TEMPLATE

            // a completed dialog has one: its deployment name comes from it
            const template = this.templateSelected
            if(!template) return

            // store the environment in local storage
            const lastUsedEnvironment = {
                cloud: template.cloud,
                environmentName: template.environment
            }

            this.updateLastUsedEnvironment({
                lastUsedEnvironment,
                username: this.getUsername
            })

            // template mode needs no environment; the draft route does, and requires one before this runs
            const route = { query, name: page, params: { dashboard, environment: this.selectedEnvironment?.name, slug: slugify(this.fn)! } }
            if(this.$router.name == 'overview') {
                await openEditor(route, dashboardPath, this)
            } else {
                await this.$router.replace({ query: {} })
                // what opens the dashboard's dialog
                const editorQuery = _.omit(query, 'blueprintProject')
                const inDashboard = { ...route, query: editorQuery, params: { ...route.params, project: this._projectPath!.split('/') } }
                if(await openEditorInDashboard(inDashboard, this)) return
                window.location.href = this.$router.resolve(inDashboard).href
            }
        },
        createNewEnvironment() {
            this.creatingEnvironment = true
        },
        redirectToNewEnvironment() {
            // Pass this page as the return target: the user is sent away to make
            // an environment and comes back here with it preselected. Without an
            // explicit target the dialog treats the trip as one-way.
            (this.$refs.environmentDialog as {beginEnvironmentCreation(target?: string): Promise<void>}).beginEnvironmentCreation(
                window.location.pathname + window.location.search
            )
        },

        performRedirect(e?: Event) {
            e?.preventDefault()
            if(this.creatingEnvironment) {
                this.redirectToNewEnvironment()
            } else {
                this.redirectToTemplateEditor()
            }
        }

    },
    async mounted() {
        if(!standalone) {
            fetchCurrentTag(encodeURIComponent(this._projectPath)).then(tag => this.currentTag = tag ?? null)
        }

        await this.homeProjectDefaultBranchPromise

        fetchBranches(encodeURIComponent(this._projectPath)).then(branches => this.mainBranchCommitId = branches.find(b => b.name == this.homeProjectDefaultBranch)?.commit?.id)
        if(sessionStorage['instantiate_env']) {
            this.env = sessionStorage['instantiate_env']
            delete sessionStorage['instantiate_env']
        }
    }
})
</script>
<template>
    <environment-creation-dialog v-if="applicationBlueprint && creatingEnvironment" ref="environmentDialog"
        @environmentNameChange="env => createEnvironmentName = env"
        @cloudProviderChange="provider => createEnvironmentProvider = provider"
        :cloud-provider="templateSelected && templateSelected.cloud" />
    <div v-else-if="applicationBlueprint">
        <gl-form-group label="Name" class="col-md-4 align_left">
            <gl-form-input id="input1" data-testid="deployment-name-input" @change="userSpecifiedDeploymentName = true" v-model="fn"
                name="input['template-name']" type="text" />

        </gl-form-group>
        <div class="deploy-dialog col-md-6" v-if="instantiateAs != 'template'">
            <p>{{ __("Select an environment to deploy this template to:") }}</p>
            <environment-selection :model-value="selectedEnvironment" @update:modelValue="selectedEnvironment = $event" :provider="templateSelected && templateSelected.cloud"
                :error="deployDialogError" @createNewEnvironment="createNewEnvironment"
                :environment-creation="!standalone || forceEnvCreation" />

            <div v-if="currentTag && shouldProvideVersionSelection" class="gl-mt-7">
                <gl-form-radio v-model="bprev" :value="currentTag.name">Use the current release of
                    {{ applicationBlueprint.title }} (<b>{{ currentTag.name }}</b>)</gl-form-radio>
                <gl-form-radio v-model="bprev" :value="homeProjectDefaultBranch"> Use the latest (unreleased) version</gl-form-radio>
            </div>
        </div>
    </div>
</template>
<style scoped>
/* TODO move this into gitlab oc */
.deploy-dialog :deep(.custom-control-input:checked ~ .custom-control-label::before) {
    background-color: #00D2D9 !important;
}
</style>
