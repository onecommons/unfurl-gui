<script lang="ts">
import {defineComponent} from 'vue'
import type {NavigationGuardNext, RouteLocationNormalized} from '@gitlab/vue-router-vue3'
import { GlModal, GlModalDirective, GlFormGroup, GlFormInput, GlTabs} from '@gitlab/ui';
import _ from 'lodash';
import { mapGetters, mapActions, mapMutations } from 'vuex';
import createFlash, { FLASH_TYPES } from 'oc_vue_shared/client_utils/oc-flash';
import { __ } from '~/locale';
import OcCard from '../../../project_overview/components/shared/oc_card.vue';
import OcList from '../../../project_overview/components/shared/oc_list.vue';
import LazyCardList from './lazy-card-list.vue';
import OcListResource from '../../../project_overview/components/shared/oc_list_resource.vue';
import OcTemplateHeader from '../../../project_overview/components/shared/oc_template_header.vue';
import TemplateButtons from '../../../project_overview/components/template/template_buttons.vue';
import OcTab from 'oc_vue_shared/components/oc/oc-tab.vue'
import { cloudProviderFriendlyName, slugify, generateCardId, CLOUD_PROVIDER_TYPES, lookupCloudProviderAlias } from '../../util'
import { deleteDeploymentTemplate } from '../../../project_overview/store/modules/deployment_template_updates'
import {listenWhileMounted} from 'oc_vue_shared/bus'
import {projectPathToHomeRoute} from 'oc_vue_shared/client_utils/dashboard'

console.assert(OcTab as any)

type Json = Record<string, any>
interface Modal {show(): void}

const statusPropDefinition = {
    type: String,
    default: () => 'hidden'
}

export default defineComponent({
    name: 'DeploymentResources',
    components: {
        GlModal,
        GlFormGroup,
        GlFormInput,
        //GlFormCheckbox,
        OcCard,
        OcList,
        OcListResource,
        OcTemplateHeader,
        TemplateButtons,
        LazyCardList,
        GlTabs, OcTab
    },

    props: {
        target: {
            type: String,
            default: () => 'Environment'
        },
        saveStatus: statusPropDefinition,
        deleteStatus: statusPropDefinition,
        mergeStatus: statusPropDefinition,
        deployStatus: statusPropDefinition,
        cancelStatus: statusPropDefinition,
        displayValidation: {
            type: Boolean,
            default: false,
        },
        displayStatus: {
            type: Boolean,
            default: false,
        },
        readonly: {
            type: Boolean,
            default: false
        },
        renderInputs: {
            type: Boolean,
            default: true
        },
        customTitle: {
            type: String,
            default: () => ''
        },
        filter: Function
    },

    emits: ['addProvider', 'addTopLevelResource', 'deleteResource', 'saveTemplate'],

    directives: {
        GlModal: GlModalDirective
    },

    data() {
        return {
            uiTimeout: null as ReturnType<typeof setTimeout> | null,
            createNodeResourceData: {} as Json,
            // what the connect modal is connecting, from launchModalToConnect
            connectNodeResourceData: {} as Json,
            deleteNodeData: {} as Json,
            loadingDeployment: false,
            deployButton: false,
            resourceName: '',
            userEditedResourceName: false,
            alertNameExists: null as boolean | null,
            selectedTemplate: {} as Json,
            completedRequirements: false,
            completedMainInputs: false,
            selected: {} as Json,
            nodeTitle: '',
            nodeAction: '',
            durationOfAlerts: 5000,
            // '' until something is picked; the connect button is disabled until then
            selectedServiceToConnect: '' as '' | Json,
            selectingTopLevel: false,
            topLevelSelection: {} as Json,
            providerSelection: {} as Json,
            // Page-level modals are only needed on user action (create /
            // delete / connect). Defer mounting them until after the main
            // render so they don't slow first paint.
            modalsReady: false
        };
    },

    computed: {
        ...mapGetters([
            'availableResourceTypesForRequirement',
            'getPrimaryCard',
            'primaryCardProperties',
            'getCardProperties',
            'getCardsInTopology',
            'getHiddenCardsInTopology',
            'getDeploymentTemplate',
            'getDependencies',
            'safeToNavigateAway',
            'requirementMatchIsValid',
            'resolveRequirementMatchTitle',
            'cardIsValid',
            'getUsername',
            'getHomeProjectPath',
            'getValidEnvironmentConnections',
            'getHomeProjectPath',
            'getApplicationBlueprint',
            'instantiableResourceTypes',
            'resolveResourceTypeFromAny',
            'getCurrentEnvironment',
            'getTypeCategory'
        ]),

        pipelinesPath(){
            return `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/pipelines`
        },

        primaryPropsDelete() {
            return {
                text: this.nodeAction || __('Delete'),
                attributes: {category: 'primary', variant: 'danger'},
            };
        },

        getNameResourceModal() {
            return this.selectedRequirement?.name || __('Resource')
        },

        ocTemplateResourcePrimary() {
            return {
                text: __("Next"),
                attributes: {category: 'primary', variant: 'confirm', disabled: (this.resourceName.length === 0 || this.alertNameExists || Object.keys(this.selected).length === 0)}
            };
        },

        ocTopLevelPrimary() {
            return {
                text: __("Next"),
                attributes: {category: 'primary', variant: 'confirm', disabled: (!Object.keys(this.topLevelSelection).length || !this.resourceName.length || this.alertNameExists)}
            };
        },

        alertProviderExists() {
            if(!this.providerSelection) return false
            const env = this.getCurrentEnvironment
            if(!env) return false
            const connections = Array.isArray(env.connections)? env.connections: Object.values(env.connections)

            return connections.some((conn: Json) => conn.type == this.providerSelection.name)
        },

        ocProviderPrimary() {

            const nameIssue = !Object.keys(this.providerSelection).length || !this.resourceName.length || this.alertNameExists
            const disabled = nameIssue || this.alertProviderExists
            return {
                text: __("Next"),
                attributes: {category: 'primary', variant: 'confirm', disabled}
            };
        },

        ocResourceToConnectPrimary() {
            return {
                text: __("Next"),
                attributes: {category: 'primary', variant: 'confirm', disabled: Object.keys(this.selectedServiceToConnect).length === 0}
            };
        },

        cancelProps() {
            return {
                text: __('Cancel'),
            };
        },
        targetName() {
            if(this.target == 'Environment') {
                return this.getCurrentEnvironment?.name
            } else {
                return this.getDeploymentTemplate?.title
            }

        },
        selectedRequirement() {
            return this.createNodeResourceData?.requirement
        },

        primaryCardStatus() {
            if(this.displayStatus && this.getDeploymentTemplate.status == 1) {
                return 1
            }
            return undefined

        },

        mappedAvailableTypes() {
            const mapping: Record<string, Json[]> = {}
            for(const type of this.instantiableResourceTypes) {
                // hack to eliminate huge number of apps when cloudmap isn't aligned with dashboard
                if(type.extends.some((ext: string) => ext.startsWith('App@') || ext.startsWith('unfurl.nodes.App@'))) continue

                const badge = type.metadata?.category || type.extends.map(this.resolveResourceTypeFromAny).find((ext: Json | undefined) => ext?.metadata?.category)?.metadata?.category || 'Other'

                if(badge == 'app') continue
                const children = mapping[badge] || []
                children.push(type)
                mapping[badge] = children
            }

            return mapping
        },

        categories() {
            // ensure Other is last
            return _.uniq(['Other', ...Object.keys(this.mappedAvailableTypes || {})]).reverse()
        },

        // the provider types this environment has: saved connections, and
        // cards for any added since -- other cards resolve to no provider
        environmentProviderTypes(): string[] {
            const types = [
                ...Object.values<{type?: string}>(this.getCurrentEnvironment?.connections || {}).map(c => c?.type),
                ...[this.getPrimaryCard, ...(this.getPrimaryCard?.name ? this.getCardsInTopology(this.getPrimaryCard.name) : [])]
                    .map((card: {type?: string} | undefined) => card?.type),
            ]
            return types.map(lookupCloudProviderAlias).filter((t): t is string => !!t)
        },
        availableProviderTypes() {
            if(this.selectingProvider) { // force recompute when modal opens
                // From the shared list, not a local copy: this had three of the
                // five spelled out, so gcp and aws were never offered.
                // resolveResourceTypeFromAny returns undefined for a type the
                // environment has not loaded, which renders as a blank row.
                // Any provider can be a secondary -- a GCP DNS zone in an aws
                // environment, a k8s container host in a gcp one -- but not one
                // the environment already has.
                return CLOUD_PROVIDER_TYPES
                    .filter(type => !this.environmentProviderTypes.includes(type))
                    .map(this.resolveResourceTypeFromAny).filter(Boolean)
            }
            return []
        },

        presentableCards() {
            const topologyCards = this.getCardsInTopology(this.getPrimaryCard.name)
            if(typeof this.filter != 'function') {
                return topologyCards
            } else {
                return topologyCards.filter(this.filter)
            }
        },

        presentableHiddenCards() {
            if(!this.getPrimaryCard?.name) return []
            const hiddenCards = this.getHiddenCardsInTopology(this.getPrimaryCard.name)
            if(typeof this.filter != 'function') {
                return hiddenCards
            } else {
                return hiddenCards.filter(this.filter)
            }
        },

        hiddenResourcesCard() {
            // Synthetic card used as the wrapper for the nested hidden
            // resources. The real cards are passed via :children so they
            // render inside, matching the prod→runner_cluster nesting.
            return {
                name: '__hidden_resources__',
                title: `${__('Hidden Resources')} (${this.presentableHiddenCards.length})`,
                __typename: 'ResourceTemplate',
                _localTypeName: ''
            }
        },

        selectingProvider: {
            get() { return this.$route.query.hasOwnProperty('newProvider') },
            set(val: boolean) {

                const query = {...this.$route.query}
                if(val) { query.newProvider = null }
                else { delete query.newProvider }

                if(! _.isEqual(query, this.$route.query)) {
                    this.$router.push({...this.$route, query})
                }
            }
        },

    },

    watch: {
        selected: function(val) {
            if(Object.keys(val).length > 0) {
                if(!this.userEditedResourceName) {
                    this.resourceName = this.resolveResourceTypeFromAny(val.name)?.title || val._localName || val.title;
                }
            }
        },

        topLevelSelection: function(val) {
            if(Object.keys(val).length > 0) {
                if(!this.userEditedResourceName) {
                    this.resourceName = val._localName || val.name;
                }
            }
        },

        providerSelection: function(val) {
            if(Object.keys(val).length > 0) {
                if(!this.userEditedResourceName) {
                    this.resourceName = cloudProviderFriendlyName(val._localName) || val._localName || val.name;
                }
            }
        },


        resourceName: function(val) {
            this.alertNameExists = this.requirementMatchIsValid(slugify(val));
        }
    },
    created() {

        listenWhileMounted(this, 'moveToElement', (obj: any) => {
            const { elId } = obj;
            this.scrollDown(elId, 500);
        });

        listenWhileMounted(this, 'placeTempRequirement', (obj) => {
            // See launchModal — force-mount deferred modals first.
            this.modalsReady = true;
            this.$nextTick(() => {
                const ref = this.$refs['oc-template-resource'] as Modal | undefined;
                setTimeout(() => {
                    this.createNodeResourceData = obj as Json;
                    ref && ref.show();
                }, 100);
            });
        });

        listenWhileMounted(this, 'launchModalToConnect', (obj) => {
            this.connectNodeResourceData = obj as Json;
            this.launchModal('oc-connect-resource', 250);
        });

    },

    beforeMount() {
        // NOTE this doesn't work without https
        window.addEventListener('beforeunload', this.unloadHandler);
        this.setRouterHook((to: RouteLocationNormalized, from: RouteLocationNormalized, next: NavigationGuardNext) => {
            // A query or hash change stays on this page -- it is how the provider
            // modal opens, right after a provider is added -- so there is nothing
            // to warn about, and confirming discarded the provider just added.
            if(to.path == from.path) { next(); return }
            if(!this.safeToNavigateAway) {
                const result = confirm(__('You have unsaved changes.  Press OK to continue'));
                if(!result) { next(false); return; } // never call next twice
                this.clearPreparedMutations();
            }
            next();
        });
    },

    mounted() {
        if(window.location.hash) {
            try {
                this.scrollDown(window.location.hash)
            } catch(e) {}
        }
        // Mount modals after first paint. requestIdleCallback gives the
        // browser a chance to paint + settle layout before we spend time
        // instantiating 5 gl-modals that aren't visible yet.
        const deferMount = () => { this.modalsReady = true };
        if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(deferMount, { timeout: 2000 });
        } else {
            setTimeout(deferMount, 500);
        }
    },

    beforeUnmount() {
        window.removeEventListener('beforeunload', this.unloadHandler);
        this.setRouterHook(null);
    },

    methods: {
        ...mapMutations([
            'setRouterHook',
            'clearPreparedMutations',
            'resetStagedChanges',
            'pushPreparedMutation'
        ]),
        ...mapActions([
            'syncGlobalVars',
            'createNodeResource',
            'savePrimaryCard',
            'saveCards',
            'saveTemplateResources',
            'deleteNode',
            'saveResourceInState',
            'connectNodeResource',
            'deleteDeploymentTemplate',
            'commitPreparedMutations',
            'runEnvironmentSaveHooks',
        ]),

        promptAddExternalResource() {
            this.selectingTopLevel = true
        },

        promptAddProvider() {
            this.selectingProvider = true
        },

        unloadHandler(e: BeforeUnloadEvent): void {
            if(!this.safeToNavigateAway) {
                // NOTE most users will not see this message because browsers can override it
                e.returnValue = "You have unsaved changes.";
            }
        },

        scrollDown(elId: string, timeOut=500): void {
            clearTimeout(this.uiTimeout ?? undefined);
            const rawName = elId.replace('#', '');
            const anchorId = generateCardId(rawName);
            // If the target is in the hidden collapsible, force it to
            // expand + fully mount so the anchor exists in the DOM.
            if(this.presentableHiddenCards.some((c: Json) => c.name == rawName)) {
                (this.$refs.hiddenResources as {mountAll(): void} | undefined)?.mountAll();
            }
            this.uiTimeout = setTimeout(
                () => {
                    let anchor = document.querySelector(`#${CSS.escape(anchorId)}`);
                    anchor = anchor || document.querySelector(elId.startsWith('#') ? elId  : `#${elId}`)
                    anchor?.scrollIntoView({behavior: "smooth", block: "start", inline: "start"});
                },
                timeOut,
            );
        },

        launchModal(refId: string, timeToWait: number): void {
            // Modals are deferred-mounted via modalsReady. Force-mount
            // them now so the ref exists when we try to .show().
            this.modalsReady = true;
            this.$nextTick(() => {
                const ref = this.$refs[refId] as Modal | undefined;
                setTimeout(() => {
                    ref && ref.show();
                }, timeToWait);
            });
        },

        async triggerSave(reason?: string) {
            try {
                if(reason != 'deploy') { await this.runEnvironmentSaveHooks() }
                await this.commitPreparedMutations();
                this.$emit('saveTemplate')
                createFlash({
                    message: __(`${this.target || 'Template'} was saved successfully!`),
                    type: FLASH_TYPES.SUCCESS,
                    duration: this.durationOfAlerts,
                });
                return true;
            } catch (e) {
                console.error(e);
                createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
                return false;
            }
        },

        cleanModalResource() {
            this.resourceName = '';
            this.selected = {};
            this.userEditedResourceName = false;
            this.topLevelSelection = {}
            this.providerSelection = {}
        },

        async onSubmitDeleteTemplateModal() {
            try {
                this.clearPreparedMutations();
                this.resetStagedChanges();
                // TODO this is ugly
                if(this.target != 'Environment') {
                    this.pushPreparedMutation(deleteDeploymentTemplate({name: this.$route.params.slug as string}))
                    await this.commitPreparedMutations()
                }
                this.$emit('deleteResource');
                if (this.target == 'Environment') return
                //if (isOk) { deleteDeploymentTemplate should throw errors
                this.$router.push({ name: 'projectHome' }); // NOTE can we do this on failure too?
                //}
            }catch (e) {
                console.error(e);
                createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
            }
        },

        openModalDeleteTemplate() {
            this.launchModal('oc-delete-template', 500);
        },


        // NOTE this kicks off instantiation of a ResourceTemplate from a ResourceType
        async onSubmitTemplateResourceModal() {
            try {
                this.createNodeResourceData.name = slugify(this.resourceName);
                this.createNodeResourceData.title = this.resourceName;
                const created = await this.createNodeResource({...this.createNodeResourceData, selection: this.selected});
                if(created){
                    this.cleanModalResource();
                    this.scrollDown(this.createNodeResourceData.name, 500);
                }
            }catch (e) {
                console.error(e);
                createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
            }
        },

        async onSubmitModalConnect() {
            //throw new Error('connectNodeResource needs to be reimplemented')
            // the connect button is disabled until something is picked
            const selection = this.selectedServiceToConnect
            if(!selection) return
            try {
                // the action reads a live Resource as `resource`, anything else by name;
                // `nodeResource` here was read by nothing, so connecting did nothing
                const target = selection.__typename == 'Resource'? {resource: selection}: {externalResource: selection.name}
                await this.connectNodeResource({ ...target, ...this.connectNodeResourceData });
            }catch(e) {
                console.error(e);
                createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
            }
        },

        async handleDeleteNode() {
            try {
                await this.deleteNode(this.deleteNodeData);
            } catch (e) {
                console.error(e);
                createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
            }
        },


        getLegendOfModal() {
            const gerundize = (word: string) => {
                let nword = word.toLowerCase();
                if ( nword.match( /[^aeiou]e$/i ) ) {
                    nword = nword.slice(0, nword.length-1);
                } else if ( nword.match( /[^aeiou][aeiou][^aeiou]$/i ) ) {
                    nword = nword + nword.slice(nword.length-1, nword.length);
                }
                return nword + 'ing';
            };
            return `Are you sure you want to ${this.nodeAction.toLowerCase()} <b>${this.nodeTitle}</b>? <span style="text-transform: capitalize;">${gerundize(this.nodeAction)}</span> <b>${this.nodeTitle}</b> might affect other resources that are linked to it.`;
        },

        legendDeleteTemplate() {
            return `Are you sure you want to delete <b>${this.targetName}</b>?`;
        },

        replaceSpaceWithDash(str: string){
            return str.replace(/ /g, '-');
        },
        onDeleteNode(obj: Json) {
            this.deleteNodeData = obj;
            this.nodeAction = obj.action? obj.action : __('Delete');
            this.nodeTitle = this.resolveRequirementMatchTitle(obj.name);
            this.launchModal('oc-delete-node', 500);

        },
        testId(category: string) {
            return 'external-resource-tab-' + category
        },
        categoryTitle(category: string) {
            return this.getTypeCategory(category)?.title || 'Other'
        }
    },
});
</script>
<template>
    <div>
        <!-- Header of templates -->
        <oc-template-header v-if="target != 'Environment'" :header-info="{ title: getDeploymentTemplate.title, cloud: getDeploymentTemplate.cloud, environment: $route.params.environment}"/>
            <!-- Content -->
        <div class="row-fluid">
            <oc-card
                :display-validation="displayValidation"
                :display-status="displayStatus"
                :main-card-class="'primary-card'"
                :use-status="primaryCardStatus"
                :custom-title="customTitle"
                :readonly="readonly"
                :card="(typeof filter == 'function' ? filter(getPrimaryCard) && getPrimaryCard: getPrimaryCard) || null"
                :is-primary="true"
                class="gl-mb-6"
                @deleteNode="onDeleteNode"
                :children="presentableCards"
                :child-class="{'gl-mb-6': true}"
                >
                <!-- @vue-expect-error `this` in a template is typed as possibly undefined -->
                <template v-if="this.$slots.header" #header>
                    <slot name="header"></slot>
                </template>
                <!-- @vue-expect-error `this` in a template is typed as possibly undefined -->
                <template v-if="this.$slots.status" #status>
                    <slot name="status"></slot>
                </template>
                <template #controls="card">
                    <slot name="primary-controls" v-bind="card || {}"></slot>
                </template>
                <template #footer-controls>
                    <slot name="primary-controls-footer"></slot>
                </template>
                <!-- slots can't be in nested templates -->
                <template #child-controls="card">
                    <slot name="controls" v-bind="card || {}"></slot>
                </template>
                <template #child-content="card">
                    <slot name="card-content-pre"></slot>

                    <oc-list
                            :display-validation="displayValidation"
                            :render-inputs="renderInputs"
                            :display-status="displayStatus"
                            :template-dependencies="getDependencies(card.name)"
                            :title-key="card.title"
                            :readonly="readonly"
                            :card="card"
                            />
                </template>
                <template #content>
                    <!-- Inputs -->
                    <!--oc-inputs :card="getPrimaryCard" :main-inputs="primaryCardProperties" :component-key="1" /-->

                    <slot name="primary-pre"/>
                    <!-- Requirements List -->
                    <oc-list v-if="Object.keys(getPrimaryCard).length > 0 && (typeof filter == 'function' ? filter(getPrimaryCard) && getPrimaryCard: getPrimaryCard)"
                        :display-validation="displayValidation"
                        :render-inputs="renderInputs"
                        :display-status="displayStatus"
                        :title-key="getPrimaryCard.title"
                        :cloud="getDeploymentTemplate.cloud"
                        :deployment-template="getDeploymentTemplate"
                        :template-dependencies="getDependencies(getPrimaryCard.name)"
                        :readonly="readonly"
                        :card="getPrimaryCard"
                        />
                </template>
            </oc-card>
        </div>
        <!-- End Content -->

        <!-- Hidden Resources: lazily mounted + imperative toggle via shared component. -->
        <lazy-card-list
            v-if="presentableHiddenCards.length > 0"
            ref="hiddenResources"
            :cards="presentableHiddenCards"
            :title="__('Hidden Resources')"
            :display-validation="displayValidation"
            :display-status="displayStatus"
            :readonly="readonly"
            @deleteNode="onDeleteNode"
        >
            <template #controls="cardSlot">
                <slot name="controls" v-bind="cardSlot || {}"></slot>
            </template>
            <template #content="cardSlot">
                <oc-list
                    :display-validation="displayValidation"
                    :render-inputs="renderInputs"
                    :display-status="displayStatus"
                    :template-dependencies="getDependencies(cardSlot.name)"
                    :title-key="cardSlot.title"
                    :readonly="readonly"
                    :card="cardSlot"
                />
            </template>
        </lazy-card-list>

        <!-- Buttons -->
        <template-buttons
            :loading-deployment="loadingDeployment"
            :deploy-button="deployButton"
            :save-status="saveStatus"
            :delete-status="deleteStatus"
            :merge-status="mergeStatus"
            :cancel-status="cancelStatus"
            :deploy-status="deployStatus"
            :target="target"
            @saveTemplate="triggerSave()"
            @launchModalDeleteTemplate="openModalDeleteTemplate()"
            />


        <!-- Modals deferred to requestIdleCallback after first paint.
             See data().modalsReady + mounted() for the trigger. -->
        <template v-if="modalsReady">
        <gl-modal
            modal-id="toplevel-selection"
            size="lg"
            title="Add an external resource"
            :action-primary="ocTopLevelPrimary"
            :action-cancel="cancelProps"
            @primary="$emit('addTopLevelResource', {selection: topLevelSelection, title: resourceName})"
            @cancel="cleanModalResource"
            v-model="selectingTopLevel"
        >
            <div style="min-height: 500px">
                <gl-tabs>
                    <oc-tab
                        v-for="category in categories"
                        :title="categoryTitle(category)"
                        :key="category"
                        :title-testid="testId(category)"
                        :title-count="mappedAvailableTypes[category] && mappedAvailableTypes[category].length"
                    >
                        <oc-list-resource v-model="topLevelSelection" :filtered-resource-by-type="[]" :deployment-template="getDeploymentTemplate" :valid-resource-types="mappedAvailableTypes[category]"/>
                    </oc-tab>

                </gl-tabs>

                <gl-form-group label="Name" class="col-md-4 align_left gl-pl-0 gl-mt-4">
                    <gl-form-input id="input2" data-testid="create-resource-template-title" @input="userEditedResourceName = true" v-model="resourceName" type="text"  />
                    <small v-if="alertNameExists" class="alert-input">{{ __("The name already exists -- please choose a unique name!") }}</small>
                </gl-form-group>
            </div>

        </gl-modal>

        <gl-modal
            modal-id="provider-selection"
            size="lg"
            title="Add a provider connection"
            :action-primary="ocProviderPrimary"
            :action-cancel="cancelProps"
            @primary="$emit('addProvider', {selection: providerSelection, title: resourceName})"
            @cancel="cleanModalResource"
            v-model="selectingProvider"
        >
            <oc-list-resource v-model="providerSelection" :filtered-resource-by-type="[]" :deployment-template="getDeploymentTemplate" :valid-resource-types="availableProviderTypes"/>

            <gl-form-group label="Name" class="col-md-4 align_left gl-pl-0 gl-mt-4">
                <gl-form-input id="input2" data-testid="create-provider-title" @input="userEditedResourceName = true" v-model="resourceName" type="text"  />
                <small v-if="alertProviderExists" class="alert-input">{{ __("Your environment already has this type of provider.") }}</small>
                <small v-else-if="alertNameExists" class="alert-input">{{ __("The name already exists -- please choose a unique name!") }}</small>
            </gl-form-group>

        </gl-modal>

            <!-- Modal Resource Template -->
        <gl-modal
            ref="oc-template-resource"
            modal-id="oc-template-resource"
            size="lg"
            :title="`Choose a ${getNameResourceModal} template`"
            :action-primary="ocTemplateResourcePrimary"
            :action-cancel="cancelProps"
            @primary="onSubmitTemplateResourceModal"
            @cancel="cleanModalResource"
            >

          <oc-list-resource v-model="selected" :name-of-resource="getNameResourceModal" :filtered-resource-by-type="[]" :deployment-template="getDeploymentTemplate" :cloud="getDeploymentTemplate.cloud" :valid-resource-types="availableResourceTypesForRequirement(selectedRequirement)" :resourceType="selectedRequirement && selectedRequirement.type"/>

            <gl-form-group label="Name" class="col-md-4 align_left gl-pl-0 gl-mt-4">
                <gl-form-input id="input1" @input="userEditedResourceName = true" v-model="resourceName" type="text"  /><small v-if="alertNameExists" class="alert-input">{{ __("The name already exists -- please choose a unique name!") }}</small>
            </gl-form-group>
        </gl-modal>

            <!-- Modal to delete -->
        <!-- @vue-expect-error _uid comes from @vue/compat and is not typed -->
        <gl-modal
            ref="oc-delete-node"
            :modal-id="`delete-modal-${_uid}`"
            size="md"
            :title="`${nodeAction} ${nodeTitle}`"
            :action-primary="primaryPropsDelete"
            :action-cancel="cancelProps"
            @primary="handleDeleteNode"
            >
            <p v-html="getLegendOfModal()"></p>
        </gl-modal>

        <!-- Modal Connect -->
        <gl-modal
            ref="oc-connect-resource"
            :modal-id="__('oc-connect-resource')"
            size="lg"
            :title="`Connect to  ${getNameResourceModal} resource`" :action-primary="ocResourceToConnectPrimary"
            :action-cancel="cancelProps"
            @primary="onSubmitModalConnect"
            >
            <oc-list-resource v-model="selectedServiceToConnect" :name-of-resource="getNameResourceModal" :filtered-resource-by-type="[]" :cloud="getDeploymentTemplate.cloud" :valid-resource-types="getValidEnvironmentConnections($route.params.environment, selectedRequirement)"/>
        </gl-modal>
        <gl-modal
            :ref="__('oc-delete-template')"
            :modal-id="__('oc-delete-template')"
            size="md"

            :title="`Delete ${target}: ${targetName}`"
            :action-primary="primaryPropsDelete"
            :action-cancel="cancelProps"
            @primary="onSubmitDeleteTemplateModal"
            >
            <p v-html="legendDeleteTemplate()"></p>
        </gl-modal>
        </template>
    </div>
</template>
