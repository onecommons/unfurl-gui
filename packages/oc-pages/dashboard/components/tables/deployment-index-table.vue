<script lang="ts">
import TableComponent from 'oc_vue_shared/components/oc/table.vue'
import {OcTab, EnvironmentSelection, LocalDeploy, AutostopInner} from 'oc_vue_shared/components/oc'
import CombinedCell from '../cells/combined-cell.vue'
import EnvironmentCell from '../cells/environment-cell.vue'
import ResourceCell from '../cells/resource-cell.vue'
import DeploymentControls from '../cells/deployment-controls.vue'
import LastDeploy from './deployment-index-table/last-deploy.vue'
import {GlTabs, GlModal, GlFormInput, GlFormGroup} from '@gitlab/ui'
import {mapGetters, mapActions, mapMutations} from 'vuex'
import {triggerIncrementalDeployment} from 'oc_vue_shared/client_utils/pipelines'
import {projectPathToHomeRoute} from 'oc_vue_shared/client_utils/dashboard'
import { FLASH_TYPES } from 'oc_vue_shared/client_utils/oc-flash';
import {nextTick, defineComponent} from 'vue'
import type {PropType} from 'vue'
import type {TableField} from 'oc_vue_shared/components/oc/table.vue'
import _ from 'lodash'
import * as routes from '../../router/constants'
import {openEditorInDashboard} from '../../router/open-editor'
import MergeRequestsTable from './merge-requests-table.vue'

const standalone = window.gon.unfurl_gui

type Json = Record<string, any>
interface Target {deployment: Json, environment: Json}
interface TableScope {item: Json}
interface TabFilter {title: string, filter?(item: Json): boolean}

function deploymentGroupBy(item: Json) {
    let result
    try{
        result = `${item.deployment.name}:${item.application.name}:${item.environment.name}`
    } catch(e) { return }
    return result
}

const tabFilters: TabFilter[] = [
    {
        title: 'All'
    },
    {
        title: 'Running',
        filter(item) { return item.isRunning}
    },
    {
        title: 'In Progress',
        filter(item) {
            return (
                !item.jobStatusIsUnsuccessful &&
                !item.isDeployed &&
                !item.isDraft &&
                !item.isUndeployed
            )
        }
    },
    {
        title: 'Drafts',
        filter(item) { return item.isDraft }
    },

    // hide irrelevant tabs for standalone
    // #!if !standalone

    {
        title: 'Merge Requests',
        filter(item) { return false }
    },
    {
        title: 'Auto Stop Scheduled',
        filter(item) {
            return item.autostopScheduled
        }
    },

    // #!endif

    {
        title: 'Failed',
        filter(item) { return item.isFailed }
    },
    {
        title: 'Destroyed',
        filter(item) { return item.isUndeployed }
    },
]

export default defineComponent({
    components: {
        TableComponent,
        CombinedCell,
        EnvironmentCell,
        ResourceCell,
        DeploymentControls,
        LastDeploy,
        GlModal,
        GlTabs,
        OcTab,
        EnvironmentSelection,
        GlFormInput,
        GlFormGroup,
        MergeRequestsTable,
        AutostopInner,
        LocalDeploy
    },
    props: {
        items: {
            type: Array as PropType<Json[]>,
            required: true
        },
        hideFilter: {
            type: Boolean,
            default: false
        },
        noMargin: {
            type: Boolean,
            default: false
        },
        noRouter: {
            type: Boolean,
            default: false
        },
        tabs: {
            type: Boolean,
            default: false
        }
    },
    data() {
        const glDark = !!document.querySelector('body.gl-dark')
        const self = this
        const fields: TableField[] = [
            {key: 'deployment', groupBy: deploymentGroupBy, label: 'Deployment'},
            {
                key: 'environment',
                label: 'Environments',
                s: 'Environment',
                groupBy: (item: Json) => item.environment?.name
            },
            {
                key: 'resource',
                label: 'Resources',
                textValue: (item: Json) => item.resource?.title,
                groupBy: (item: Json) => item.resource?.name,
                pluralize: (count: number, item: Json) => self.pluralizeResources(count, item),
                s: 'Resource'
            },
            {
                key: 'last-deploy',
                label: 'Last Update',
                textValue: () => '',
            },
            {
                key: 'controls',
                label: 'Open',
                tableBodyStyles: {'justify-content': 'flex-end'},
                groupBy: (item: Json) => item.context.deployment?.name,
                textValue: () => '',
            },
        ]

        const query = this.$route.query
        const show = query?.show as string
        let currentTab = tabFilters.findIndex(tab => tab.title.toLowerCase() == show?.toLowerCase())
        if(currentTab == -1) currentTab = 0

        const intent = '', target = null as Target | null, newDeploymentTitle = null as string | null
        // an environment's name until environment-selection resolves it
        const cloneTargetEnvironment = null as Json | string | null
        return {fields, routes, intent, target, transition: false, currentTab, newDeploymentTitle, cloneTargetEnvironment, glDark, autostop: null as number | null, standalone}

    },
    methods: {
        ...mapActions([
            'deleteDeployment',
            'deployInto',
            'undeployFrom',
            'cloneDeployment',
            'addUrlPoll',
            'renameDeployment',
            'createFlash',
            'populateJobsList',
            'loadDashboard',
            'populateDeploymentItems',
        ]),
        ...mapMutations(['createError']),
        // every intent is set together with its target
        requireTarget(): Target {
            if(!this.target) throw new Error('no deployment selected')
            return this.target
        },
        async deploy() {
            await this.deployInto(this.deploymentParameters)
            if(this.hasCriticalErrors) return
            const {deployment, environment} = this.requireTarget()
            window.location.href = this.$router.resolve({
                name: routes.OC_DASHBOARD_DEPLOYMENTS,
                params: {
                    name: deployment.name,
                    environment: environment.name
                },
                query: {
                  show: 'console'
                }
            }).href
        },
        async undeploy() {
            await this.undeployFrom(this.deploymentParameters)
            if(this.hasCriticalErrors) return
            const {deployment, environment} = this.requireTarget()
            window.location.href = this.$router.resolve({
                name: routes.OC_DASHBOARD_DEPLOYMENTS,
                params: {
                    name: deployment.name,
                    environment: environment.name
                },
                query: {
                  show: 'console'
                }
            }).href
        },
        async scheduleAutostop() {
            const {deployment, environment} = this.requireTarget()
            const deploymentItem = this.deploymentItemDirect({deployment, environment})
            if(deploymentItem.isAutostopCancelable) {
                await deploymentItem.cancelAutostop()
            }
            await this.undeployFrom({
                ...this.deploymentParameters,
                schedule: `${this.autostop} seconds`
            })
            if(this.hasCriticalErrors) return

            await Promise.all([
                this.loadDashboard(),
                this.populateJobsList()
            ])

            await this.populateDeploymentItems(this.getDashboardItems)
        },
        statuses(scope: TableScope) { return _.uniqBy<any>(scope.item.context.deployment?.statuses || [], resource => resource?.status) },
        resumeEditingLink(scope: TableScope) {
            const
                application = scope.item.context.application,
                deployment = scope.item.context.deployment,
                environment = scope.item.context.environment,
                routerName = this.$router.name
            let to
            if(routerName == 'overview') {
                to =  {
                    name: 'deploymentDraftPage',
                    query: {
                        fn: deployment.title,
                    },
                    params: {
                        environment: environment.name,
                        slug: deployment.name
                    }
                }
                return {to}
            } else {
                to = `/${deployment.projectPath}/deployment-drafts/${environment.name}/${deployment.name}?fn=${deployment.title}`
                return to
            }
        },
        deploymentAttrs(scope: TableScope) {
            const context = scope.item.context
            let href
            if(context.deployment?.__typename == 'DeploymentTemplate') href = this.resumeEditingLink(scope)
            else href = this.noRouter?
                `/dashboard/deployments/${context.environment.name}/${context.deployment.name}`: // TODO use from routes.js
                {name: routes.OC_DASHBOARD_DEPLOYMENTS, params: {name: context.deployment.name, environment: context.environment.name}}
            const result = typeof href == 'string'? {href}: {to: href}
            return result
        },
        async onModalConfirmed() {
            const intent = this.intent
            const {deployment, environment} = this.requireTarget()
            const deploymentItem = this.deploymentItemDirect({deployment, environment})

            await nextTick() // wait until modal is closed before doing anything

            switch(intent) {
                case 'rename':
                    if(deployment.title == this.newDeploymentTitle) return
                    await this.renameDeployment({deploymentName: deployment.name, environmentName: environment.name, newTitle: this.newDeploymentTitle})
                    if(! this.hasCriticalErrors) await this.refreshDashboard()
                    return
                case 'undeploy':
                    // the dialog showed the command to run
                    if(standalone) return
                    if(deploymentItem.isAutostopCancelable) {
                        await deploymentItem.cancelAutostop()
                    }
                    this.undeploy()
                    return
                case 'scheduleAutostop':
                    this.scheduleAutostop()
                    return
                case 'deploy':
                    this.deploy()
                    return
                case 'delete':
                    await this.deleteDeployment({deploymentName: deployment.name, environmentName: environment.name})
                    // The table scrolls to $route.hash, which still names the row
                    // being removed. Load-bearing now that nothing reloads.
                    this.$router.replace({hash: '#_'})
                    await this.handleDeleteRedirect()
                    return
                case 'clone':
                    const cloneTarget = this.cloneTargetEnvironment
                    const targetEnvironmentName = typeof cloneTarget == 'string'? cloneTarget: cloneTarget?.name
                    const targetEnvironment = this.lookupEnvironment(targetEnvironmentName)
                    this.createFlash({
                        message: `Cloning ${deployment?.title}...`,
                        type: FLASH_TYPES.SUCCESS,
                        duration: 5000
                    })
                    const clonedDeploymentName = await this.cloneDeployment({
                        deployment,
                        environment,
                        newDeploymentTitle: this.newDeploymentTitle,
                        targetEnvironment,
                    })
                    if(this.hasCriticalErrors) return
                    this.createFlash({
                        message: `Clone complete - redirecting`,
                        type: FLASH_TYPES.SUCCESS,
                        duration: 5000
                    })
                    const redirectLocation = `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/deployments/${targetEnvironmentName}/${clonedDeploymentName}`
                    window.location.href = redirectLocation
                    return
                case 'incRedeploy':
                    const variables = deploymentItem.pipeline.variables
                    const upstreamBranch = deploymentItem.pipeline.upstream_branch
                    const upstreamCommit = deploymentItem.pipeline.upstream_commit_id
                    const upstreamPipeline = deploymentItem.pipeline.upstream_pipeline_id
                    const upstreamProject = deploymentItem.pipeline.upstream_project_id
                    await triggerIncrementalDeployment(
                        this.pipelinesPath,
                        {variables, upstreamBranch, upstreamCommit, upstreamPipeline, upstreamProject}
                    )
                    return
                case 'edit':
                    window.location.href = sessionStorage['editing-target']
                    return
                default:
                    return

            }
        },
        onIntentToRename(deployment: Json, environment: Json) {
            this.intent = 'rename'
            this.target = {deployment, environment}
            this.newDeploymentTitle = deployment.title
        },
        onIntentToDelete(deployment: Json, environment: Json) {
            this.intent = 'delete'
            this.target = {deployment, environment}
        },
        onIntentToStop(deployment: Json, environment: Json) {
            this.intent = 'undeploy'
            this.target = {deployment, environment}
        },
        onIntentToStart(deployment: Json, environment: Json) {
            this.intent = 'deploy'
            this.target = {deployment, environment}
        },
        onIntentToClone(deployment: Json, environment: Json) {
            this.intent = 'clone'
            this.target = {deployment, environment}
            this.cloneTargetEnvironment = environment.name
            this.newDeploymentTitle = deployment.title
        },
        onIntentToLocalDeploy(deployment: Json, environment: Json) {
            this.intent = 'localDeploy'
            this.target = {deployment, environment}
        },
        onIntentToRedeploy(deployment: Json, environment: Json) {
            this.intent = 'incRedeploy'
            this.target = {deployment, environment}
        },
        onIntentToScheduleAutostop(deployment: Json, environment: Json) {
            this.intent = 'scheduleAutostop'
            this.target = {deployment, environment}
        },

        async onIntentToEdit(deployment: Json, environment: Json) {
            this.target = {deployment, environment}
            const deploymentItem = this.deploymentItemDirect({environment, deployment})
            if(deploymentItem?.isDraft) {
                if(this.$router.name == 'dashboard' && await openEditorInDashboard(sessionStorage['editing-target'], this)) {
                    // the router encodes the address its own way, and Cancel compares it
                    sessionStorage['editing-target'] = window.location.pathname + decodeURIComponent(window.location.search)
                    return
                }
                window.location.href = sessionStorage['editing-target']
            } else {
                this.intent = 'edit'
            }
        },

        rowClass(item: Json, type: string) {
            if (type !== 'row') return
            if(`#${item?.context?.deployment?.name}` == this.$route.hash) return 'highlight'
        },
        // TODO merge these
        deploymentItem(scope: TableScope, method?: string, ...args: unknown[]) {
            const environment = scope.item.context.environment
            const deployment = scope.item.context.deployment
            return this.deploymentItemDirect({deployment, environment}, method, ...args)
        },
        deploymentNameId(n: string) {
            return `deployment-${n}`
        },
        pluralizeResources(count: number, item: Json) {
          if(count != 0) return
          const deploymentItem = this.deploymentItem({item})
          if(deploymentItem?.isDraft) return 'Not yet deployed'
          //if(deploymentItem?.jobStatusIsUnsuccessful) return  ''
          return 'No resources'

        },
        async handleDeleteRedirect() {
            if(this.$route.name == routes.OC_DASHBOARD_DEPLOYMENTS) {
                window.location.href = this.$router.resolve({name: routes.OC_DASHBOARD_DEPLOYMENTS_INDEX}).href
            } else {
                await this.refreshDashboard()
            }
        },
        // commitPreparedMutations writes, and stops: it never reconciles
        // table_data, which is what this table renders. So a rename leaves the
        // old title on the row and a delete leaves the row. This is what
        // scheduleAutostop already does with its own write.
        async refreshDashboard() {
            await Promise.all([
                this.loadDashboard(),
                this.populateJobsList()
            ])

            // loadDashboard rebuilds the rows; this rebuilds the items they are
            // read through, which is what drops a deleted deployment.
            await this.populateDeploymentItems(this.getDashboardItems)
        },
    },
    computed: {
        // No actions until it's done: a row can be from the last visit, and
        // what prevents one can be in a deployment that isn't loaded yet.
        // Not mapped: the blueprint's page shows this table without this getter.
        deploymentsProgress(): unknown {
            return this.$store.getters.deploymentsProgress
        },
        ...mapGetters([
            'pipelinesPath',
            'UNFURL_MOCK_DEPLOY',
            'lookupDeployPath',
            'lookupEnvironment',
            'getDeploymentDictionary',
            'getHomeProjectPath',
            'getCurrentNamespace',
            'getCurrentEnvironment',
            'getDeploymentTemplate',
            'deploymentItemDirect',
            'deleteDeploymentPreventedBy',
            'undeployPreventedBy',
            'hasCriticalErrors',
            'mergeRequests',
            'getDashboardItems'
        ]),
        intentToDeletePreventedBy() {
            if(this.intent != 'delete') return []
            const {deployment, environment} = this.requireTarget()
            return this.deleteDeploymentPreventedBy(deployment.name, environment.name)
        },
        ableToDelete() {
            return this.intent == 'delete' && this.intentToDeletePreventedBy.length == 0
        },
        intentToUndeployPreventedBy() {
            if(this.intent != 'undeploy') return []
            const {deployment, environment} = this.requireTarget()
            return this.undeployPreventedBy(deployment.name, environment.name)
        },
        ableToUndeploy() {
            return this.intent == 'undeploy' && this.intentToUndeployPreventedBy.length == 0
        },
        projectPath() {
            const {deployment, environment} = this.requireTarget()
            if(deployment.__typename == 'DeploymentTemplate') {
                return deployment.projectPath
            } else {
                const templateName = deployment.deploymentTemplate
                const template = this.getDeploymentDictionary(deployment.name, environment.name).DeploymentTemplate[templateName]
                return template?.projectPath
            }
        },
        deploymentParameters() {
            const {deployment, environment} = this.requireTarget()
            const projectUrl = `${window.gon.gitlab_url}/${this.projectPath}.git`
            const deploymentBlueprint = deployment.__typename == 'DeploymentTemplate'?
                deployment.name : deployment.deploymentTemplate
            const mockDeploy = this.UNFURL_MOCK_DEPLOY
            return {
                projectUrl,
                deploymentBlueprint,
                deployPath: this.targetDeploymentDir,
                environmentName: environment.name,
                deploymentName: deployment.name,
                mockDeploy
            }
        },
        targetDeploymentDir() {
            if(!this.target) return ''
            const {environment, deployment} = this.target
            return `environments/${environment.name}/${this.projectPath}/${deployment.name}`
        },
        modal: {
            set(val: boolean) {
                if(!val) this.intent = ''
            },
            get() {
                return !!this.intent
            }
        },
        modalTitle() {
            const targetTitle = this.target?.deployment?.title || this.target?.deployment?.name
            switch(this.intent){
                case 'delete':
                    if(this.ableToDelete) {
                        return `Are you sure you want to delete ${targetTitle}?`
                    } else {
                        return `${targetTitle} can't be safely deleted yet.`
                    }
                case 'undeploy':
                    if(this.ableToUndeploy) {
                        return `Are you sure you want to teardown ${targetTitle}?` //It will not be deleted and you will be able to redeploy at any time.`
                    } else {
                        return `${targetTitle} can't be safely torn down yet.`
                    }
                case 'localDeploy':
                    return `Deploy ${targetTitle} locally with Unfurl`
                case 'incRedeploy':
                    return `Force an update of ${targetTitle}?`
                case 'edit':
                    return `Edit deployment '${targetTitle}'?`
                case 'scheduleAutostop':
                    const {deployment, environment} = this.requireTarget()
                    const deploymentItem = this.deploymentItemDirect({deployment, environment})

                    if(deploymentItem.isAutostopCancelable) {
                        return 'Reschedule Auto Stop'
                    }

                    return 'Schedule Auto Stop'
                default:
                    return `${this.intent.toString().slice(0, 1)?.toUpperCase()}${this.intent.toString().slice(1)} ${targetTitle}?`
            }
        },
        useTabs() {
            return this.tabs && !this.noRouter
        },
        itemsSorted() {
            const self = this
            const result = [...this.items]
            result.sort((a,b) => {
                const diA = self.deploymentItem({item: a})
                const diB = self.deploymentItem({item: b})


                let createdAtA = diA?.createdAt || 0
                let createdAtB = diB?.createdAt || 0

                // sort as int, maintain position when missing
                if(createdAtA == 0) createdAtA = createdAtB - -1
                if(createdAtB == 0) createdAtB = createdAtA - -1

                return createdAtB - createdAtA

            })
            return result
        },
        itemsByTab(): Json[][] {
            if(!this.useTabs) return []
            const result: Json[][] = []
            for(const tab of tabFilters) {
                const tabItems: Json[] = []
                for(const item of this.itemsSorted) {
                    const deploymentItem = this.deploymentItem({item})
                    if(!deploymentItem) {
                        this.createError({message: `Deployment item not found for ${item?.deployment?.name}`, context: item, severity: 'major', issue: 'Unfurl GUI should not be considering these valid deployments'})
                        continue
                    }
                    if(!tab.filter || tab.filter(deploymentItem)) {
                        tabItems.push(item)
                    }
                }
                result.push(tabItems)
            }
            return result
        },
        countsByTab(): number[] {
            if(!this.useTabs) return []
            let result = this.itemsByTab.map(list => {
                const counts = _.countBy(list, (item) => item.context.environment?.name + ':' + item.context.deployment?.name)
                return Object.keys(counts).length
            })
            result[tabFilters.findIndex(tf => tf.title == 'Merge Requests')] += this.mergeRequests.length
            result[tabFilters.findIndex(tf => tf.title == 'All')] += this.mergeRequests.length
            return result
        },
        tableItems() {
            if(this.useTabs) {
                return this.itemsByTab[this.currentTab]
            }
            return this.itemsSorted
        },
        deleteWarning() {
            return this.intent == 'delete' && this.deploymentItemDirect(this.requireTarget(), 'isRunning')
        },
        provider() {
            return this.target?.environment?.primary_provider?.type ?? null
        },
        actionPrimary() {
            return {
                text: (this.intent == 'delete' && (this.deleteWarning || !this.ableToDelete)) ? 'Delete Anyway':
                    this.intent == 'undeploy' && !this.ableToUndeploy? 'Undeploy Anyway':
                    this.intent == 'localDeploy' ? 'OK': 'Confirm',
                attributes: {
                    variant: 'confirm',
                    disabled: this.modalPrimaryDisabled
                }
            }
        },
        modalPrimaryDisabled() {
            if(this.intent == 'scheduleAutostop') {
                return !this.autostop || this.autostop <= 0
            }

            return false
        },
        actionCancel() {
            if(this.intent == 'localDeploy') return null
            return {text: 'Cancel'}
        },
        modalSize() {
            return this.intent == 'localDeploy'? 'lg': 'sm'
        },
        inferredLocalDeployIntent() {
            const matchingParams = this.$route.query?.show == 'local-deploy' && this.$route.params.name && this.$route.params.environment
            const loaded = this.getDeploymentTemplate?.name && this.getCurrentEnvironment?.name

            return matchingParams && loaded
        },
        tabFilterList() { return tabFilters },
        showingMergeRequestsTab() {
            return this.currentTab == tabFilters.findIndex(tf => tf.title == 'Merge Requests')
        }
    },
    watch: {
        items: {
            immediate: true,
            handler(val) {
                for(const item of val) {
                    const deploymentItem = this.deploymentItemDirect({deployment: item.deployment, environment: item.environment})
                    if(deploymentItem?.isRunning && item.deployment?.url && !window.gon.unfurl_gui) this.addUrlPoll({deployment: item.deployment, environment: item.environment})
                }
            }
        },
        currentTab(val) {
            const path = this.$route.path
            const show = val == 0? undefined : tabFilters[val]?.title?.toLowerCase()
            const query = {show}
            this.$router.replace({path, query})
        },
        inferredLocalDeployIntent: {
            immediate: true,
            handler(val) {
                if(val) {
                    this.onIntentToLocalDeploy(this.getDeploymentTemplate, this.getCurrentEnvironment)
                }
            }
        },
        modal(val) {
            if(!val && this.$route.query.show) {
                const newRoute = {...this.$route}
                const {show, ...query} = newRoute.query
                newRoute.query = query

                this.$router.replace(newRoute)
            }
        }
    },
    async mounted() {
        const vm = this
        const container = this.$refs.container as HTMLElement
        container.style.transition = 'none'
        this.transition = false
        container.style.transition = ''

        if(this.$route.hash) {
            setTimeout(
                () => {
                    vm.transition = true
                    let el = document.querySelector(`#${vm.deploymentNameId(vm.$route.hash.slice(1))}`)
                    if(el) {
                        el.scrollIntoView()
                    }
                },
                500
            )
        }
    },
    tabFilters
})
</script>
<template>
    <div ref="container" class="deployment-index-table" :class="{transition, 'gl-dark': glDark}">
        <gl-modal
            modalId="deployment-index-table"
            :title="modalTitle"
            v-model="modal"
            :size="modalSize"
            noFocusOnShow
            :actionPrimary="actionPrimary"
            :actionCancel="actionCancel"
            @primary="onModalConfirmed"
            >
            <template v-if="target">
            <div
                v-if="intent == 'delete' && !ableToDelete"
                class="gl-m-5">
                <ol>
                    <li v-for="reason in intentToDeletePreventedBy" :key="reason" v-html="reason" />
                </ol>
            </div>
            <div
                v-else-if="deleteWarning"
                class="gl-m-5"
                >
                <div style="color: red">
                    If you delete a deployment before <b>teardown</b>, you will not be able to stop the deployment via unfurl.cloud.
                </div>
                <div class="gl-mt-3">
                    Please consider running teardown first if you have not already or reporting an issue as alternatives to deletion.
                </div>
            </div>
            <div
                v-if="intent == 'undeploy' && !ableToUndeploy && !standalone"
                class="gl-m-5">
                <ol>
                    <li v-for="reason in intentToUndeployPreventedBy" :key="reason" v-html="reason" />
                </ol>
            </div>
            <autostop-inner
                v-if="intent == 'scheduleAutostop'"
                :model-value="autostop"
                @update:modelValue="autostop = $event"
            />
            <div v-if="['clone', 'rename'].includes(intent)">
                <gl-form-group class="gl-m-5" label="New deployment title">
                    <gl-form-input v-model="newDeploymentTitle"/>
                    <environment-selection
                        v-if="intent == 'clone'"
                        class="gl-mt-3"
                        :model-value="cloneTargetEnvironment"
                        @update:modelValue="cloneTargetEnvironment = $event"
                        :provider="target.environment.primary_provider?.type"
                    />
                </gl-form-group>
            </div>
            <div class="gl-m-5" v-if="intent == 'edit'">
                <div v-if="deploymentItemDirect({deployment: target.deployment, environment: target.environment}, 'isUndeployed')">
                    <p>
                        <b>Warning</b>: Re-deploying after you've torn down a deployment is not supported
                    </p>
                </div>
                <div v-else-if="deploymentItemDirect({deployment: target.deployment, environment: target.environment}, 'isDeployed')">
                    <p>
                        Some resources may have already been created for <b>{{target.deployment.title}}</b>.
                    </p>
                    <p>
                        Updates to this deployment may be applied differently than expected.
                    </p>

                </div>
            </div>
            <div class="gl-m-5" v-if="intent == 'localDeploy'">
                <local-deploy :environment="target.environment" :deployment="target.deployment" />
            </div>
            <div class="gl-m-5" v-if="intent == 'undeploy' && standalone">
                <local-deploy teardown :environment="target.environment" :deployment="target.deployment" />
            </div>
            </template>
        </gl-modal>
        <gl-tabs v-model="currentTab" v-if="useTabs">
            <oc-tab :titleCount="countsByTab[index]" :title="tab.title" :key="tab.title" v-for="(tab, index) in tabFilterList"/>
        </gl-tabs>
        <table-component v-show="!showingMergeRequestsTab" :noMargin="noMargin" :hideFilter="hideFilter" :useCollapseAll="false" :items="tableItems" :fields="fields" :row-class="rowClass">
            <template #deployment$head>
                <div class="gl-ml-3" style="padding-left: 30px">
                    {{__('Deployment')}}
                </div>
            </template>
            <template #deployment="scope">
                <combined-cell v-if="scope.item.context.deployment" :noRouter="noRouter" :scope="scope" :application="scope.item.context.application" :deployment="scope.item.context.deployment" :environment="scope.item.context.environment"/>
            </template>
            <!--template #resource$empty="scope">
                <div v-if="hasDeployPath(scope)">{{__('Not yet deployed')}}</div>
            </template-->
            <template #resource="scope">
                <resource-cell v-if="scope.item.context.deployment" :noRouter="noRouter" :resource="scope.item.context.resource" :deployment="scope.item.context.deployment" :environment="scope.item.context.environment"/>
            </template>
            <template #environment="scope">
                <environment-cell :noRouter="noRouter" :environment="scope.item.context.environment"/>
            </template>
            <template #last-deploy$all="scope">
                <div v-if="scope.item._depth == 0" style="letter-spacing: -0.06em">
                    <last-deploy :deployment-item="deploymentItem(scope)" />
                </div>

            </template>

            <template #controls$head> <div></div> </template>
            <template #controls$all="scope">
                <deployment-controls
                    @renameDeployment="onIntentToRename"
                    @startDeployment="onIntentToStart"
                    @stopDeployment="onIntentToStop"
                    @deleteDeployment="onIntentToDelete"
                    @cloneDeployment="onIntentToClone"
                    @localDeploy="onIntentToLocalDeploy"
                    @incRedeploy="onIntentToRedeploy"
                    @scheduleAutostop="onIntentToScheduleAutostop"
                    @edit="onIntentToEdit"
                    v-if="scope.item._depth == 0 && !deploymentsProgress"
                    :scope="scope"
                />
            </template>

        </table-component>
        <p class="gl-mt-7"/>
        <!-- @vue-expect-error `this` in a template is typed as possibly undefined -->
        <h3 v-if="tabs && currentTab == 0 && this.mergeRequests.length > 0">Open Merge Requests</h3>
        <!-- @vue-expect-error `this` in a template is typed as possibly undefined -->
        <merge-requests-table :noRouter="noRouter" v-show="(tabs && currentTab == 0 && this.mergeRequests.length > 0) || showingMergeRequestsTab" />
    </div>

</template>
<style>
[id^="deployment-index-table"].modal-body { min-height: 0; padding: 0; }
</style>
<style scoped>

/* Narrower than its columns (about 1000px on a deployment's own page), the row
   ran off the right edge: cells wrap at spaces, and what still does not fit
   scrolls -- min-content makes the table grow to it, or the wrapper would only
   clip. The actions dropdown is fixed-positioned, so the scroller cannot clip it. */
.deployment-index-table {
    overflow-x: auto;
}
.deployment-index-table :deep(.oc-table) {
    min-width: min-content;
}
.deployment-index-table :deep(.oc-table-row > *) {
    white-space: normal;
}

.deployment-index-table :deep(.highlight) {
    background-color: white;
    transition: background-color 0.5s;
}

.deployment-index-table.transition :deep(.highlight) {
    background-color: #FDFFE3;
}

.deployment-index-table.gl-dark :deep(.highlight) {
    background-color: black;
    transition: background-color 0.5s;
}

.deployment-index-table.gl-dark.transition :deep(.highlight) {
    background-color: #181A00;
}

.external-link-container :deep(button) {
    font-size: 1em;
    padding: 6px 9px;
    bottom: -2px
}
</style>
